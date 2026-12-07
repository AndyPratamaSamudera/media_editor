import { describe, expect, it } from 'vitest'
import { charBoundaries, cleanFontName, groupLines, groupRuns, matchFont, sampleTextColors, type TextRun } from '../../src/modules/pdf-text/textModel'
import { positionAt, readingOrder, selectionRects } from '../../src/modules/pdf-text/textSelection'
import { wordsToRuns } from '../../src/modules/ocr/ocr'

const run = (str: string, x: number, baseline: number, size = 10, fontName = 'f1'): TextRun => ({
  str, x, baseline, width: str.length * size * 0.5, size, ascent: 0.8, descent: 0.2, fontName,
})
const measure = (s: string) => s.length

describe('grouping PDF text', () => {
  it('joins runs on one baseline into a line, inserting spaces at gaps', () => {
    const lines = groupRuns([run('World', 40, 100.5), run('Hello', 10, 100)])
    expect(lines).toHaveLength(1)
    expect(lines[0].text).toBe('Hello World')
    expect(lines[0]).toMatchObject({ x: 10, top: 92, bottom: 102.5, baseline: 100 })
  })

  it('splits columns at wide gaps', () => {
    const lines = groupRuns([run('Left', 10, 100), run('Right', 300, 100)])
    expect(lines.map((l) => l.text)).toEqual(['Left', 'Right'])
  })

  it('groups evenly spaced lines into a paragraph, but not other columns or styles', () => {
    const lines = groupRuns([
      run('First line of text', 10, 100),
      run('second line here', 10, 112),
      run('third line', 10, 124),
      run('Column two', 300, 100),
      run('Column two b', 300, 112),
      run('Heading', 10, 160, 18, 'bold'),
      run('After heading', 10, 190),
    ])
    const blocks = groupLines(lines)
    const texts = blocks.map((b) => b.lines.map((l) => l.text).join(' / '))
    expect(texts).toContain('First line of text / second line here / third line')
    expect(texts).toContain('Column two / Column two b')
    expect(texts).toContain('Heading')
    expect(texts).toContain('After heading')
    const para = blocks.find((b) => b.lines.length === 3)!
    expect(para.pitch).toBeCloseTo(12)
    // Keys are deterministic.
    expect(groupLines(lines).map((b) => b.key)).toEqual(blocks.map((b) => b.key))
  })

  it('a line with a different pitch starts a new block', () => {
    const blocks = groupLines(groupRuns([run('a', 10, 100), run('b', 10, 112), run('c', 10, 129)]))
    expect(blocks.map((b) => b.lines.length)).toEqual([2, 1])
  })
})

describe('font matching', () => {
  it('maps known families to metric-compatible fonts', () => {
    expect(matchFont({ name: 'ABCDEF+Calibri-Bold' })).toMatchObject({ family: 'calibri', bold: true, italic: false, quality: 'metric', original: 'Calibri-Bold' })
    expect(matchFont({ name: 'TimesNewRomanPS-ItalicMT' })).toMatchObject({ family: 'times', italic: true, quality: 'metric' })
    expect(matchFont({ name: 'ArialMT' })).toMatchObject({ family: 'arial', quality: 'metric' })
    expect(matchFont({ name: 'CourierNewPSMT' })).toMatchObject({ family: 'courier' })
    expect(matchFont({ name: 'LiberationSerif' })).toMatchObject({ family: 'times', quality: 'metric' })
  })
  it('falls back by style class', () => {
    expect(matchFont({ name: 'Georgia' })).toMatchObject({ family: 'times', quality: 'similar' })
    expect(matchFont({ name: 'Verdana' })).toMatchObject({ family: 'arial', quality: 'similar' })
    expect(matchFont({ name: 'Foo', monospace: true })).toMatchObject({ family: 'courier' })
    expect(matchFont(null, 'serif')).toMatchObject({ family: 'times', quality: 'similar' })
    expect(matchFont({ name: 'OpenSans-SemiBold' })).toMatchObject({ family: 'arial', bold: true })
  })
  it('cleans subset prefixes', () => {
    expect(cleanFontName('XYZABC+Roboto_Regular')).toBe('Roboto-Regular')
  })
})

describe('colour sampling', () => {
  it('finds the background around and the ink inside a box', () => {
    const w = 20
    const h = 10
    const data = new Uint8ClampedArray(w * h * 4)
    for (let i = 0; i < w * h; i++) data.set([250, 240, 200, 255], i * 4) // cream paper
    for (let y = 4; y < 7; y++) for (let x = 6; x < 14; x++) data.set([20, 40, 160, 255], (y * w + x) * 4) // blue text
    const c = sampleTextColors(data, w, h, { x: 5, y: 3, width: 10, height: 5 }, 2)
    expect(c.background).toBe('#faf0c8')
    expect(c.text).toBe('#1428a0')
  })
  it('defaults to black on white-ish backgrounds without ink', () => {
    const data = new Uint8ClampedArray(10 * 10 * 4).fill(255)
    expect(sampleTextColors(data, 10, 10, { x: 2, y: 2, width: 5, height: 5 })).toEqual({ text: '#000000', background: '#ffffff' })
  })
})

describe('text selection for markup', () => {
  const lines = groupRuns([run('abcd', 10, 100), run('efgh', 10, 112), run('ijkl', 10, 124)])
  const order = readingOrder(groupLines(lines))
  it('char boundaries are proportional', () => {
    expect(charBoundaries(run('abcd', 10, 100), measure)).toEqual([10, 15, 20, 25, 30])
  })
  it('finds positions and builds per-line rectangles in either drag direction', () => {
    const a = positionAt(order, { x: 16, y: 98 }, measure)!
    const b = positionAt(order, { x: 21, y: 122 }, measure)!
    expect(a).toEqual({ line: 0, x: 15 })
    expect(b).toEqual({ line: 2, x: 20 })
    const rects = selectionRects(order, b, a)
    expect(rects).toHaveLength(3)
    expect(rects[0]).toMatchObject({ x: 15, width: 15, y: 92, height: 10 })
    expect(rects[1]).toMatchObject({ x: 10, width: 20 })
    expect(rects[2]).toMatchObject({ x: 10, width: 10 })
  })
  it('ignores presses far from text', () => {
    expect(positionAt(order, { x: 200, y: 400 }, measure, 14)).toBeNull()
  })
})

describe('OCR result mapping', () => {
  it('maps word boxes from render pixels to page space', () => {
    const scale = 300 / 72
    const runs = wordsToRuns(
      [
        {
          paragraphs: [
            {
              lines: [
                {
                  baseline: { x0: 0, y0: 500, x1: 1000, y1: 500 },
                  bbox: { x0: 100, y0: 450, x1: 600, y1: 512 },
                  rowAttributes: { rowHeight: 50 },
                  words: [
                    { text: 'Hello', confidence: 90, bbox: { x0: 100, y0: 460, x1: 300, y1: 505 } },
                    { text: 'noise', confidence: 5, bbox: { x0: 400, y0: 460, x1: 600, y1: 505 } },
                  ],
                },
              ],
            },
          ],
        },
      ],
      scale,
    )
    expect(runs).toHaveLength(1)
    expect(runs[0].x).toBeCloseTo(24)
    expect(runs[0].baseline).toBeCloseTo(120)
    expect(runs[0].size).toBeCloseTo(12)
    expect(runs[0].width).toBeCloseTo(48)
  })
})
