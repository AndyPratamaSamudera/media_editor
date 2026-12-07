import { editorActions } from '../../stores/editorStore'
import { useViewStore } from '../../stores/viewStore'
import { getDisplayPage, pageIdAt } from '../../stores/pages'
import { toast } from '../../stores/toastStore'
import { importImageFile, ImageImportError, ACCEPTED_IMAGE_TYPES } from '../image/imageImport'
import { createImageElement } from './elementFactory'
import { zoomToScale, type Point } from '../pdf-renderer/coordinates'
import { baseToDisplay, clientToBase } from '../pdf-renderer/pageRotation'
import { frameOf, fromDisplayPlacement } from './displayGeometry'

/** Page id of the page currently in view. */
export function currentPageId(): string | undefined {
  return pageIdAt(useViewStore.getState().currentPage)
}

/** Client point → page space of a page, or null when the page is not on screen. */
export function clientToPageOf(pageId: string, clientX: number, clientY: number): Point | null {
  const page = getDisplayPage(pageId)
  const host = document.querySelector<HTMLElement>(`[data-page-id="${pageId}"]`)
  if (!page || !host) return null
  const r = host.getBoundingClientRect()
  return clientToBase(clientX, clientY, r, zoomToScale(useViewStore.getState().zoom), page.baseWidth, page.baseHeight, page.ref.rotation)
}

/** Centre of the part of a page that is currently visible, in page space. */
export function visibleCenterOfPage(pageId: string): Point {
  const page = getDisplayPage(pageId)
  const fallback = { x: (page?.baseWidth ?? 0) / 2, y: (page?.baseHeight ?? 0) / 2 }
  const host = document.querySelector<HTMLElement>(`[data-page-id="${pageId}"]`)
  const viewport = document.querySelector<HTMLElement>('[data-testid="document-viewport"]')
  if (!page || !host || !viewport) return fallback
  const r = host.getBoundingClientRect()
  const v = viewport.getBoundingClientRect()
  const left = Math.max(r.left, v.left)
  const right = Math.min(r.right, v.right)
  const top = Math.max(r.top, v.top)
  const bottom = Math.min(r.bottom, v.bottom)
  if (right <= left || bottom <= top) return fallback
  return clientToPageOf(pageId, (left + right) / 2, (top + bottom) / 2) ?? fallback
}

/** Imports image files and places them on a page (at `at`, or the visible centre). */
export async function insertImages(files: File[], pageId: string | undefined, at?: Point) {
  const page = pageId ? getDisplayPage(pageId) : undefined
  if (!page || !pageId) return
  let offset = 0
  for (const file of files) {
    try {
      const asset = await importImageFile(file)
      const centre = baseToDisplay(at ?? visibleCenterOfPage(pageId), page.baseWidth, page.baseHeight, page.ref.rotation)
      // Placed upright as seen, also on a page the user turned.
      const el = createImageElement(pageId, asset, { x: centre.x + offset, y: centre.y + offset }, { width: page.width, height: page.height })
      editorActions.add(fromDisplayPlacement(el, frameOf(page)))
      offset += 16
    } catch (error) {
      toast(error instanceof ImageImportError ? error.message : `"${file.name}" could not be added.`, 'error')
    }
  }
  useViewStore.setState({ activeTool: 'select' })
}

/** Opens the system file picker for images and inserts them on the current page. */
export function pickImages() {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = ACCEPTED_IMAGE_TYPES
  input.multiple = true
  input.addEventListener('change', () => {
    const files = Array.from(input.files ?? [])
    if (files.length) void insertImages(files, currentPageId())
  })
  input.click()
}
