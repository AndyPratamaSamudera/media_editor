import { describe, expect, it } from 'vitest'
import { arrowHead, inkFromPoints, inkPath, lineBounds, lineShaft, markupLine, rectsBounds, simplifyPoints, snapAngle } from '../../src/modules/pdf-editor/shapes'
import { applyPatch, elementBox, moveElementPatch } from '../../src/modules/pdf-editor/elementBox'
import type { LineElement, MarkupElement } from '../../src/types/elements'

describe('shape geometry', () => {
  it('line bounds and 45° snapping', () => {
    expect(lineBounds(10, 50, 30, 20)).toEqual({ x: 10, y: 20, width: 20, height: 30 })
    const p = snapAngle({ x: 0, y: 0 }, { x: 10, y: 1 })
    expect(p.y).toBeCloseTo(0)
    expect(p.x).toBeCloseTo(Math.hypot(10, 1))
    const d = snapAngle({ x: 0, y: 0 }, { x: 10, y: 9 })
    expect(d.x).toBeCloseTo(d.y)
  })

  it('arrow heads point along the line and the shaft stops short of them', () => {
    const [tip, l, r] = arrowHead({ x: 0, y: 0 }, { x: 100, y: 0 }, 2)
    expect(tip).toEqual({ x: 100, y: 0 })
    expect(l.x).toBeLessThan(100)
    expect(l.y).toBeCloseTo(-r.y)
    const [a, b] = lineShaft({ x: 0, y: 0 }, { x: 100, y: 0 }, 2, false, true)
    expect(a).toEqual({ x: 0, y: 0 })
    expect(b.x).toBeLessThan(100)
    expect(b.x).toBeGreaterThan(l.x - 1)
  })

  it('ink boxes enclose the stroke and points become relative', () => {
    const ink = inkFromPoints([10, 10, 20, 30], 4)
    expect(ink).toMatchObject({ x: 8, y: 8, width: 14, height: 24, naturalWidth: 14, naturalHeight: 24 })
    expect(ink.points).toEqual([2, 2, 12, 22])
  })

  it('ink paths are smooth curves through midpoints', () => {
    expect(inkPath([0, 0])).toMatch(/^M 0 0 L/)
    expect(inkPath([0, 0, 10, 0, 20, 10])).toBe('M 0 0 Q 10 0 15 5 L 20 10')
  })

  it('simplification drops near-duplicate points but keeps the ends', () => {
    expect(simplifyPoints([0, 0, 0.1, 0, 0.2, 0, 5, 0, 5.1, 0], 1)).toEqual([0, 0, 5, 0, 5.1, 0])
  })

  it('markup lines sit under the baseline (underline) and through the middle (strike)', () => {
    const r = { y: 100, height: 14 }
    expect(markupLine(r, 'underline').centre).toBeCloseTo(112.32)
    expect(markupLine(r, 'strikeout').centre).toBeCloseTo(107.7)
    expect(rectsBounds([{ x: 0, y: 0, width: 10, height: 5 }, { x: 5, y: 10, width: 20, height: 5 }])).toEqual({ x: 0, y: 0, width: 25, height: 15 })
  })
})

describe('element boxes for annotations', () => {
  const line: LineElement = {
    id: 'l', type: 'line', pageId: 'p', x: 0, y: 0, width: 0, height: 0, rotation: 0, opacity: 1,
    x1: 10, y1: 40, x2: 50, y2: 20, color: '#000', strokeWidth: 2, arrowStart: false, arrowEnd: true,
  }
  it('a line box follows its endpoints', () => {
    expect(elementBox(line)).toMatchObject({ x: 10, y: 20, width: 40, height: 20 })
    const next = applyPatch(line, { x2: 0, y2: 0 })
    expect(next).toMatchObject({ x: 0, y: 0, width: 10, height: 40 })
  })
  it('moving moves endpoints and markup rectangles too', () => {
    const moved = applyPatch(line, moveElementPatch(applyPatch(line, {}), 5, -5) as Partial<LineElement>)
    expect(moved).toMatchObject({ x1: 15, y1: 35, x2: 55, y2: 15, x: 15, y: 15 })
    const m: MarkupElement = { id: 'm', type: 'markup', pageId: 'p', x: 0, y: 0, width: 10, height: 10, rotation: 0, opacity: 1, kind: 'highlight', color: '#ff0', rects: [{ x: 0, y: 0, width: 10, height: 10 }] }
    expect(moveElementPatch(m, 3, 4)).toMatchObject({ x: 3, y: 4, rects: [{ x: 3, y: 4, width: 10, height: 10 }] })
  })
})
