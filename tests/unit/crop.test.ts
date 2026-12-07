import { describe, expect, it } from 'vitest'
import type { ImageElement } from '../../src/types/elements'
import { clampCrop, cropPatch, fullImageRect, MIN_VISIBLE } from '../../src/modules/image/crop'
import { rotatePoint } from '../../src/modules/pdf-editor/geometry'

const img = (over: Partial<ImageElement> = {}): ImageElement => ({
  id: 'i',
  pageId: 'p',
  type: 'image',
  role: 'image',
  assetId: 'a',
  keepAspectRatio: true,
  x: 100,
  y: 200,
  width: 300,
  height: 150,
  rotation: 0,
  opacity: 1,
  ...over,
})

/** Page position of a point of the full image, given as fractions (u, v) of it. */
function imagePoint(el: ImageElement, u: number, v: number) {
  const f = fullImageRect(el)
  const c = { x: el.x + el.width / 2, y: el.y + el.height / 2 }
  const local = { x: f.x + u * f.width - c.x, y: f.y + v * f.height - c.y }
  const r = rotatePoint(local, el.rotation)
  return { x: c.x + r.x, y: c.y + r.y }
}

describe('image crop', () => {
  for (const rotation of [0, 30, -90, 145]) {
    it(`keeps the image fixed on the page while the crop changes (rotation ${rotation}°)`, () => {
      let el = img({ rotation })
      const probes = [
        [0.5, 0.5],
        [0.3, 0.7],
        [0.9, 0.1],
      ]
      const before = probes.map(([u, v]) => imagePoint(el, u, v))
      for (const crop of [
        { left: 0.2, top: 0, right: 0, bottom: 0 },
        { left: 0.2, top: 0.1, right: 0.05, bottom: 0.3 },
        { left: 0, top: 0.4, right: 0.25, bottom: 0 },
      ]) {
        el = { ...el, ...cropPatch(el, crop) }
        probes.forEach(([u, v], i) => {
          const p = imagePoint(el, u, v)
          expect(p.x).toBeCloseTo(before[i].x, 9)
          expect(p.y).toBeCloseTo(before[i].y, 9)
        })
      }
      // The box is the visible window.
      expect(el.width).toBeCloseTo(300 * (1 - 0 - 0.25), 9)
      expect(el.height).toBeCloseTo(150 * (1 - 0.4), 9)
    })
  }

  it('removes the crop entirely when reset', () => {
    const cropped = { ...img(), ...cropPatch(img(), { left: 0.1, top: 0.2, right: 0.3, bottom: 0 }) }
    const back = cropPatch(cropped, { left: 0, top: 0, right: 0, bottom: 0 })
    expect(back.crop).toBeUndefined()
    expect(back.x).toBeCloseTo(100, 9)
    expect(back.y).toBeCloseTo(200, 9)
    expect(back.width).toBeCloseTo(300, 9)
    expect(back.height).toBeCloseTo(150, 9)
  })

  it('always leaves part of the image visible', () => {
    const c = clampCrop({ left: 0.8, top: -1, right: 0.6, bottom: Number.NaN })
    expect(c.left + c.right).toBeCloseTo(1 - MIN_VISIBLE, 9)
    expect(c.top).toBe(0)
    expect(c.bottom).toBe(0)
  })
})
