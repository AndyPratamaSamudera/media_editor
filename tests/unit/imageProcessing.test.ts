import { describe, expect, it } from 'vitest'
import { estimatePaperWhite, hasTransparency, opaqueBounds, padBounds, whiteToAlpha } from '../../src/modules/image/imageProcessing'
import { markSize } from '../../src/modules/signature/placement'
import { nextWidth } from '../../src/modules/signature/strokes'

const px = (...rgba: number[][]) => new Uint8ClampedArray(rgba.flat())

describe('whiteToAlpha', () => {
  it('makes paper transparent and keeps black ink opaque and black', () => {
    const d = px([255, 255, 255, 255], [0, 0, 0, 255])
    whiteToAlpha(d, { paperWhite: 255 })
    expect(d[3]).toBe(0)
    expect([...d.slice(4)]).toEqual([0, 0, 0, 255])
  })

  it('turns an anti-aliased grey edge into semi-transparent black, not grey', () => {
    const d = px([128, 128, 128, 255])
    whiteToAlpha(d, { paperWhite: 255, cleanup: 0 })
    expect(d[3]).toBeGreaterThan(120)
    expect(d[3]).toBeLessThan(135)
    expect(d[0]).toBeLessThan(3) // recovered ink is black
  })

  it('keeps the colour of red stamp ink and blue pen ink', () => {
    const d = px([220, 30, 40, 255], [30, 50, 160, 255])
    whiteToAlpha(d, { paperWhite: 255 })
    expect(d[0]).toBeGreaterThan(200) // red stays red
    expect(d[1]).toBeLessThan(40)
    expect(d[3]).toBeGreaterThan(200)
    expect(d[6]).toBeGreaterThan(130) // blue stays blue
    expect(d[4]).toBeLessThan(50)
  })

  it('treats off-white paper from a phone photo as background', () => {
    const paper = [238, 236, 230, 255]
    const pixels = Array.from({ length: 90 }, () => paper)
    pixels.push(...Array.from({ length: 10 }, () => [20, 20, 25, 255]))
    const d = px(...pixels)
    const pw = estimatePaperWhite(d)
    expect(pw).toBe(238)
    whiteToAlpha(d, { paperWhite: pw })
    expect(d[3]).toBe(0)
    expect(d[90 * 4 + 3]).toBeGreaterThan(220)
  })

  it('does not treat a dark image as paper', () => {
    expect(estimatePaperWhite(px([20, 20, 20, 255], [40, 40, 40, 255], [30, 30, 30, 255]))).toBe(255)
  })

  it('respects existing transparency', () => {
    const d = px([0, 0, 0, 100])
    whiteToAlpha(d, { paperWhite: 255 })
    expect(d[3]).toBe(100)
  })
})

describe('bounds', () => {
  it('finds the opaque area and pads it within the image', () => {
    const w = 10
    const h = 6
    const d = new Uint8ClampedArray(w * h * 4)
    for (const [x, y] of [[3, 2], [6, 4]]) d[(y * w + x) * 4 + 3] = 255
    const b = opaqueBounds(d, w, h)!
    expect(b).toEqual({ x: 3, y: 2, width: 4, height: 3 })
    expect(padBounds(b, 5, w, h)).toEqual({ x: 0, y: 0, width: 10, height: 6 })
    expect(opaqueBounds(new Uint8ClampedArray(16), 2, 2)).toBeNull()
    expect(hasTransparency(d)).toBe(true)
    expect(hasTransparency(px([1, 2, 3, 255]))).toBe(false)
  })
})

describe('mark placement size', () => {
  const a4 = { width: 595.28, height: 841.89 }
  it('signatures are ~53 mm wide with their aspect ratio', () => {
    const s = markSize('signature', { width: 1200, height: 400 }, a4)
    expect(s.width).toBe(150)
    expect(s.height).toBe(50)
  })
  it('stamps are ~40 mm on their long side', () => {
    expect(markSize('stamp', { width: 500, height: 500 }, a4)).toEqual({ width: 113, height: 113 })
    const tall = markSize('stamp', { width: 200, height: 400 }, a4)
    expect(tall.height).toBe(113)
    expect(tall.width).toBeCloseTo(56.5)
  })
  it('stays within small pages', () => {
    const s = markSize('signature', { width: 100, height: 300 }, { width: 200, height: 150 })
    expect(s.width).toBeLessThanOrEqual(80)
    expect(s.height).toBeLessThanOrEqual(75)
  })
})

describe('pen width', () => {
  it('uses stylus pressure, and thins fast mouse strokes', () => {
    expect(nextWidth({ last: null }, 0, 0, 0, 2, 1, true)).toBeCloseTo(2 * 1.65)
    const slow = nextWidth({ last: { x: 0, y: 0, t: 0, w: 2 } }, 1, 0, 100, 2, 0, false)
    const fast = nextWidth({ last: { x: 0, y: 0, t: 0, w: 2 } }, 300, 0, 100, 2, 0, false)
    expect(fast).toBeLessThan(slow)
  })
})
