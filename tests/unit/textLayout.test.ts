import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { PDFDocument } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import { layoutText, type MeasureEm } from '../../src/modules/text-editor/textLayout'
import { FACE_METRICS, FONT_FAMILIES, unsupportedCharacters } from '../../src/modules/fonts/fontCatalog'

/** Measures with pdf-lib — what the export engine will use. */
async function pdfLibMeasurer(file: string): Promise<MeasureEm> {
  const doc = await PDFDocument.create()
  doc.registerFontkit(fontkit)
  const font = await doc.embedFont(readFileSync(`public/fonts/${file}`), { subset: true })
  return (s) => font.widthOfTextAtSize(s, 1)
}

const base = { fontSize: 10, lineHeight: 1.2, align: 'left' as const, ascent: 0.9, descent: 0.2 }
const mono: MeasureEm = (s) => Array.from(s).length * 0.5 // every char 0.5 em

describe('layoutText', () => {
  it('keeps explicit lines and sizes an auto-width box to the longest line', () => {
    const l = layoutText({ ...base, text: 'ab\nabcd', maxWidth: null }, mono)
    expect(l.lines.map((x) => x.text)).toEqual(['ab', 'abcd'])
    expect(l.width).toBe(20)
    expect(l.height).toBeCloseTo(24)
  })
  it('wraps greedily at spaces and drops trailing spaces', () => {
    const l = layoutText({ ...base, text: 'aaa bbb ccc', maxWidth: 30 }, mono)
    expect(l.lines.map((x) => x.text)).toEqual(['aaa', 'bbb', 'ccc'])
    const l2 = layoutText({ ...base, text: 'aa bb cc', maxWidth: 25 }, mono)
    expect(l2.lines.map((x) => x.text)).toEqual(['aa bb', 'cc'])
  })
  it('breaks words longer than the line', () => {
    const l = layoutText({ ...base, text: 'abcdefghij', maxWidth: 20 }, mono)
    expect(l.lines.map((x) => x.text)).toEqual(['abcd', 'efgh', 'ij'])
  })
  it('aligns lines and places baselines like CSS', () => {
    const l = layoutText({ ...base, text: 'ab\nabcd', maxWidth: null, align: 'right' }, mono)
    expect(l.lines[0].x).toBe(10)
    expect(l.lines[1].x).toBe(0)
    // half-leading (12 - 11) / 2 = 0.5, + ascent 9
    expect(l.lines[0].baseline).toBeCloseTo(9.5)
    expect(l.lines[1].baseline).toBeCloseTo(21.5)
  })
  it('keeps an empty box visible', () => {
    const l = layoutText({ ...base, text: '', maxWidth: null }, mono)
    expect(l.lines).toHaveLength(1)
    expect(l.width).toBeGreaterThan(0)
  })
})

describe('bundled fonts work with pdf-lib (export engine)', () => {
  for (const family of FONT_FAMILIES) {
    it(`${family.label} (${family.faceName}) embeds in all four styles and lays out text`, async () => {
      for (const style of ['Regular', 'Bold', 'Italic', 'BoldItalic'] as const) {
        const m = FACE_METRICS[family.face][style]
        const measure = await pdfLibMeasurer(m.file)
        const l = layoutText(
          { ...base, text: 'The quick brown fox jumps over the lazy dog. Ünïcödé — €100', maxWidth: 120, ascent: m.ascent, descent: m.descent },
          measure,
        )
        expect(l.lines.length).toBeGreaterThan(1)
        for (const line of l.lines) expect(line.width).toBeLessThanOrEqual(120 + 1e-9)
      }
    })
  }
})

describe('character coverage', () => {
  it('flags characters the font cannot draw', () => {
    expect(unsupportedCharacters('Hello, Dünya — €5', 'arial', false, false)).toEqual([])
    expect(unsupportedCharacters('漢字 ok', 'arial', false, false)).toEqual(['漢', '字', ' '].filter((c) => c !== ' '))
  })
})
