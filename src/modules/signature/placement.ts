import type { ImageAsset } from '../image/assetStore'
import type { MarkKind } from './signatureLibrary'
import { createImageElement } from '../pdf-editor/elementFactory'
import { currentPageId, visibleCenterOfPage } from '../pdf-editor/editorTools'
import { editorActions } from '../../stores/editorStore'
import { getDisplayPage } from '../../stores/pages'
import { baseToDisplay } from '../pdf-renderer/pageRotation'
import { frameOf, fromDisplayPlacement } from '../pdf-editor/displayGeometry'
import { useViewStore } from '../../stores/viewStore'

/** Typical real-world sizes: a signature ≈ 53 mm wide, a stamp ≈ 40 mm across. */
export const SIGNATURE_WIDTH_PT = 150
export const STAMP_SIZE_PT = 113

/** Size of a new signature/stamp in points, keeping the image's aspect ratio. */
export function markSize(kind: MarkKind, asset: { width: number; height: number }, page: { width: number; height: number }) {
  const ratio = asset.width / asset.height
  let width: number
  let height: number
  if (kind === 'signature') {
    width = Math.min(SIGNATURE_WIDTH_PT, page.width * 0.4)
    height = width / ratio
  } else {
    const side = Math.min(STAMP_SIZE_PT, page.width * 0.3)
    if (ratio >= 1) {
      width = side
      height = side / ratio
    } else {
      height = side
      width = side * ratio
    }
  }
  // Very tall images must still fit on the page.
  const fit = Math.min(1, (page.height * 0.5) / height)
  return { width: width * fit, height: height * fit }
}

/** Places a signature or stamp on the current page, centred in view, and selects it. */
export function placeMark(asset: ImageAsset, kind: MarkKind, pageId = currentPageId()) {
  const display = pageId ? getDisplayPage(pageId) : undefined
  if (!display || !pageId) return
  // Sized and placed on the page as seen: upright also on a page the user turned.
  const page = { width: display.width, height: display.height }
  const centre = baseToDisplay(visibleCenterOfPage(pageId), display.baseWidth, display.baseHeight, display.ref.rotation)
  const el = createImageElement(pageId, asset, centre, page, kind)
  const size = markSize(kind, asset, page)
  editorActions.add(
    fromDisplayPlacement({ ...el, width: size.width, height: size.height, x: centre.x - size.width / 2, y: centre.y - size.height / 2 }, frameOf(display)),
    kind === 'signature' ? 'Add signature' : 'Add stamp',
  )
  useViewStore.setState({ activeTool: 'select' })
}
