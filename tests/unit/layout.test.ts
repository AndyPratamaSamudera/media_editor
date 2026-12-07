import { describe, expect, it } from 'vitest'
import {
  anchorAt,
  computeLayout,
  contentPointOf,
  currentPageAt,
  pagesInRange,
  PAGE_GAP,
  VIEW_PADDING,
} from '../../src/modules/pdf-renderer/layout'

const sizes = [
  { width: 612, height: 792 },
  { width: 842, height: 595 }, // landscape
  { width: 612, height: 792 },
  { width: 300, height: 400 },
]

describe('computeLayout', () => {
  it('stacks pages with gaps and centres them', () => {
    const l = computeLayout(sizes, 1, 1000)
    expect(l.pages[0].top).toBe(VIEW_PADDING)
    expect(l.pages[1].top).toBe(VIEW_PADDING + 792 + PAGE_GAP)
    expect(l.contentWidth).toBe(1000)
    expect(l.pages[1].left).toBe(Math.round((1000 - 842) / 2))
    expect(l.contentHeight).toBe(VIEW_PADDING * 2 + 792 + 595 + 792 + 400 + PAGE_GAP * 3)
  })

  it('grows wider than the viewport when zoomed in', () => {
    const l = computeLayout(sizes, 3, 1000)
    expect(l.contentWidth).toBe(Math.ceil(842 * 3 + VIEW_PADDING * 2))
    expect(l.pages[1].left).toBe(VIEW_PADDING)
  })
})

describe('visibility', () => {
  const l = computeLayout(sizes, 1, 1000)
  it('finds pages in range', () => {
    expect(pagesInRange(l, 0, 500, 0)).toEqual([0])
    expect(pagesInRange(l, 800, 900, 0)).toEqual([0, 1])
    expect(pagesInRange(l, 0, 10_000, 0)).toEqual([0, 1, 2, 3])
  })
  it('determines the current page', () => {
    expect(currentPageAt(l, 0, 900)).toBe(0)
    expect(currentPageAt(l, l.pages[2].top, 900)).toBe(2)
    expect(currentPageAt(l, 99_999, 900)).toBe(3)
  })
})

describe('zoom anchoring', () => {
  it('keeps the same document point under the cursor across zoom levels', () => {
    const a = computeLayout(sizes, 1, 1000)
    const target = { x: a.pages[1].left + 100, y: a.pages[1].top + 200 }
    const anchor = anchorAt(a, 1, target.x, target.y)
    expect(anchor.pageIndex).toBe(1)
    expect(anchor.point.x).toBeCloseTo(100)
    expect(anchor.point.y).toBeCloseTo(200)
    const b = computeLayout(sizes, 2.5, 1000)
    const p = contentPointOf(b, 2.5, anchor)
    expect(p.x).toBeCloseTo(b.pages[1].left + 250)
    expect(p.y).toBeCloseTo(b.pages[1].top + 500)
  })
})
