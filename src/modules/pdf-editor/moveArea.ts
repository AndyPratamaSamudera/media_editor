import { AnnotationMode, type PDFDocumentProxy } from 'pdfjs-dist'
import type { EditorElement, ImageElement, Rect, ShapeElement } from '../../types/elements'
import type { DisplayPage } from '../../types/pages'
import { getSourceDocument } from '../pdf-renderer/documentRegistry'
import { releaseCanvas } from '../pdf-renderer/renderPage'
import { addAsset } from '../image/assetStore'
import { editorActions, newElementId, useEditorStore } from '../../stores/editorStore'
import { useViewStore } from '../../stores/viewStore'
import { toast } from '../../stores/toastStore'
import { MAX_CANVAS_PIXELS } from '../../config'

/**
 * "Move area": anything in a PDF page — tables, lines, vector drawings, text —
 * can be moved as a picture. The area of the original page is rendered (only
 * the page's own content, transparent where it draws nothing) into an image
 * element at the same place, and a whiteout covers the old place. Both are
 * one undo step and belong together (ImageElement.area).
 *
 * This is visual: the original content stays in the file under the cover
 * (unless "remove covered content" is chosen when downloading), and what was
 * moved is now an image — its text can no longer be selected or searched.
 */

/** Pixels per point of the picture (216 dpi), lowered for very large areas. */
const SNAPSHOT_SCALE = 3

const covers = (e: EditorElement): e is ShapeElement =>
  e.type === 'shape' && (e.role === 'whiteout' || e.role === 'text-cover' || e.role === 'redaction')

const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

async function pageSource(page: DisplayPage): Promise<{ proxy: PDFDocumentProxy; index: number }> {
  if (page.ref.lifted?.length) {
    // Images already taken out of this page are objects now: not part of the picture.
    const { liftedPageSource } = await import('../pdf-content/pageImages')
    return liftedPageSource(page.ref)
  }
  const doc = getSourceDocument(page.ref.docId)
  if (!doc) throw new Error('Source document is closed')
  return { proxy: doc.proxy, index: page.ref.sourceIndex }
}

/**
 * Renders `rect` (page space) of the page's original content. Covers and
 * redactions already on the page are painted into it, so content hidden by
 * them does not come back. Returns null if the area is empty.
 */
export async function snapshotArea(page: DisplayPage, rect: Rect, elements: EditorElement[]): Promise<{ blob: Blob; width: number; height: number } | null> {
  const { proxy, index } = await pageSource(page)
  const pdfPage = await proxy.getPage(index + 1)
  const s = Math.min(SNAPSHOT_SCALE, Math.sqrt(MAX_CANVAS_PIXELS / Math.max(1, rect.width * rect.height)))
  // The page's own rotation only: page space is the page as the PDF shows it.
  const viewport = pdfPage.getViewport({ scale: s, rotation: pdfPage.rotate })
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.ceil(rect.width * s))
  canvas.height = Math.max(1, Math.ceil(rect.height * s))
  try {
    // Our own context: given a canvas, pdf.js makes an opaque one (alpha: false)
    // and the transparent background would turn black.
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!
    await pdfPage.render({
      canvas: null,
      canvasContext: ctx,
      viewport,
      transform: [1, 0, 0, 1, -rect.x * s, -rect.y * s],
      background: 'rgba(0,0,0,0)',
      // Annotations (links, form fields, comments) stay where they are; they are not page content.
      annotationMode: AnnotationMode.DISABLE,
    }).promise
    for (const c of elements) {
      if (c.pageId !== page.ref.id || !covers(c) || !overlaps(c, rect)) continue
      ctx.save()
      ctx.fillStyle = c.fillColor ?? (c.role === 'redaction' ? '#000000' : '#ffffff')
      ctx.translate((c.x + c.width / 2 - rect.x) * s, (c.y + c.height / 2 - rect.y) * s)
      ctx.rotate((c.rotation * Math.PI) / 180)
      ctx.fillRect((-c.width / 2) * s, (-c.height / 2) * s, c.width * s, c.height * s)
      ctx.restore()
    }
    if (isBlank(ctx, canvas.width, canvas.height)) return null
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Encoding failed'))), 'image/png'))
    return { blob, width: canvas.width, height: canvas.height }
  } finally {
    releaseCanvas(canvas)
  }
}

function isBlank(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const data = ctx.getImageData(0, 0, w, h).data
  for (let i = 3; i < data.length; i += 4) if (data[i] > 8) return false
  return true
}

let busy = false

/** Turns `rect` of the page into a movable picture with a whiteout at the old place. */
export async function moveArea(page: DisplayPage, rect: Rect): Promise<void> {
  if (busy) return
  busy = true
  try {
    const shot = await snapshotArea(page, rect, useEditorStore.getState().elements)
    if (!shot) {
      toast('There is nothing in this area of the original page to move.')
      return
    }
    const pageNumber = useEditorStore.getState().pages.findIndex((p) => p.id === page.ref.id) + 1
    const asset = addAsset({ blob: shot.blob, mime: 'image/png', width: shot.width, height: shot.height, name: `Area of page ${pageNumber}` })
    const common = { pageId: page.ref.id, ...rect, rotation: 0, opacity: 1 }
    const cover: ShapeElement = {
      ...common,
      id: newElementId(),
      type: 'shape',
      shape: 'rect',
      role: 'whiteout',
      strokeColor: null,
      strokeWidth: 0,
      fillColor: '#ffffff',
    }
    const picture: ImageElement = {
      ...common,
      id: newElementId(),
      type: 'image',
      role: 'image',
      assetId: asset.id,
      keepAspectRatio: true,
      area: { coverId: cover.id },
    }
    editorActions.stopEditing()
    editorActions.moveArea(cover, picture)
    useViewStore.setState({ activeTool: 'select' })
  } catch (error) {
    console.warn('Moving the area failed', (error as Error)?.name)
    toast('This area could not be copied from the page.', 'error')
  } finally {
    busy = false
  }
}
