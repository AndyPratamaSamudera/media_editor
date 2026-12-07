import { CSS_UNITS } from './coordinates'
import { VIEW_PADDING } from './layout'
import { clampZoom, type FitMode } from '../../stores/viewStore'
import type { PageInfo } from '../../types/pdf'

export interface Size {
  width: number
  height: number
}

/**
 * Zoom that satisfies a fit mode inside the viewport.
 * Width-based modes use the widest page of the document, so a mixed
 * portrait/landscape document never scrolls sideways in its default view;
 * "page" fits the current page entirely.
 */
export function fitZoom(
  mode: Exclude<FitMode, null>,
  page: Pick<PageInfo, 'width' | 'height'>,
  viewport: Size,
  widestPageWidth = page.width,
): number {
  const availW = Math.max(50, viewport.width - VIEW_PADDING * 2)
  const availH = Math.max(50, viewport.height - VIEW_PADDING * 2)
  const widthZoom = availW / (Math.max(page.width, widestPageWidth) * CSS_UNITS)
  const pageZoom = Math.min(widthZoom, availH / (page.height * CSS_UNITS))
  if (mode === 'width') return clampZoom(widthZoom)
  if (mode === 'page') return clampZoom(pageZoom)
  // auto: never upscale past 100 %; landscape pages fit whole.
  return clampZoom(page.width > page.height ? pageZoom : Math.min(1, widthZoom))
}
