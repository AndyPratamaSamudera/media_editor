import type { Point } from './coordinates'

export interface PageSize {
  width: number
  height: number
}

export interface PageBox {
  left: number
  top: number
  width: number
  height: number
}

export interface DocumentLayout {
  pages: PageBox[]
  contentWidth: number
  contentHeight: number
}

export const PAGE_GAP = 20
export const VIEW_PADDING = 24

/**
 * Lays pages out in a vertical column, centred horizontally. Pure function of
 * page sizes, scale and the viewport width, so positions are known without
 * touching the DOM — which is what lets us virtualise rendering.
 */
export function computeLayout(
  sizes: readonly PageSize[],
  scale: number,
  viewportWidth: number,
  gap = PAGE_GAP,
  padding = VIEW_PADDING,
): DocumentLayout {
  const maxWidth = sizes.reduce((m, p) => Math.max(m, p.width * scale), 0)
  const contentWidth = Math.max(viewportWidth, Math.ceil(maxWidth + padding * 2))
  const pages: PageBox[] = []
  let y = padding
  for (const size of sizes) {
    const width = size.width * scale
    const height = size.height * scale
    pages.push({ left: Math.round((contentWidth - width) / 2), top: Math.round(y), width, height })
    y += height + gap
  }
  const contentHeight = Math.ceil(sizes.length ? y - gap + padding : padding * 2)
  return { pages, contentWidth, contentHeight }
}

/** Indices of pages that intersect [top - margin, bottom + margin]. Binary search, O(log n + k). */
export function pagesInRange(layout: DocumentLayout, top: number, bottom: number, margin: number): number[] {
  const { pages } = layout
  if (!pages.length) return []
  const from = top - margin
  const to = bottom + margin
  let lo = 0
  let hi = pages.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (pages[mid].top + pages[mid].height < from) lo = mid + 1
    else hi = mid
  }
  const out: number[] = []
  for (let i = lo; i < pages.length && pages[i].top <= to; i++) out.push(i)
  return out
}

/**
 * The page the user is "on": the one covering a reading line one third down
 * the viewport, or the nearest page above it when the line sits in a gap.
 */
export function currentPageAt(layout: DocumentLayout, scrollTop: number, viewportHeight: number): number {
  const { pages } = layout
  if (!pages.length) return 0
  const line = scrollTop + viewportHeight / 3
  let lo = 0
  let hi = pages.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (pages[mid].top <= line) lo = mid
    else hi = mid - 1
  }
  return lo
}

/** A point in the document identified independently of zoom: page index + page-space point. */
export interface DocumentAnchor {
  pageIndex: number
  point: Point
}

/** Converts a content-space point (scroll coordinates) to a zoom-independent anchor. */
export function anchorAt(layout: DocumentLayout, scale: number, contentX: number, contentY: number): DocumentAnchor {
  const pageIndex = currentPageAt(layout, contentY, 0)
  const box = layout.pages[pageIndex]
  if (!box) return { pageIndex: 0, point: { x: 0, y: 0 } }
  return { pageIndex, point: { x: (contentX - box.left) / scale, y: (contentY - box.top) / scale } }
}

/** Inverse of anchorAt for a (possibly different) layout and scale. */
export function contentPointOf(layout: DocumentLayout, scale: number, anchor: DocumentAnchor): Point {
  const box = layout.pages[anchor.pageIndex]
  if (!box) return { x: 0, y: 0 }
  return { x: box.left + anchor.point.x * scale, y: box.top + anchor.point.y * scale }
}
