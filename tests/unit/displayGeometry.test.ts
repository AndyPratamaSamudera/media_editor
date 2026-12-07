import { describe, expect, it } from 'vitest'
import { toBaseBox, toDisplayBox, type PageFrame } from '../../src/modules/pdf-editor/displayGeometry'
import { corners } from '../../src/modules/pdf-editor/geometry'
import { baseToDisplay, type QuarterTurn } from '../../src/modules/pdf-renderer/pageRotation'

const frame = (rotation: QuarterTurn): PageFrame => ({ baseWidth: 600, baseHeight: 800, rotation })
const close = (a: number, b: number) => expect(a).toBeCloseTo(b, 9)

describe('display geometry', () => {
  it('is the identity on an unturned page', () => {
    const b = { x: 10, y: 20, width: 30, height: 40, rotation: 15 }
    expect(toDisplayBox(b, frame(0))).toEqual(b)
  })

  for (const r of [90, 180, 270] as const) {
    it(`round-trips and covers the same area on a page turned ${r}°`, () => {
      const b = { x: 50, y: 120, width: 200, height: 60, rotation: 25 }
      const d = toDisplayBox(b, frame(r))
      const back = toBaseBox(d, frame(r))
      for (const k of ['x', 'y', 'width', 'height', 'rotation'] as const) close(back[k], b[k])
      // Each corner of the base box lands on the matching corner of the displayed box.
      const shown = corners(d)
      corners(b).forEach((c, i) => {
        const p = baseToDisplay(c, 600, 800, r)
        close(p.x, shown[i].x)
        close(p.y, shown[i].y)
      })
    })
  }

  it('an element stored at −90° looks upright on a page turned 90°', () => {
    const d = toDisplayBox({ x: 0, y: 0, width: 100, height: 20, rotation: -90 }, frame(90))
    expect(d.rotation).toBe(0)
  })
})
