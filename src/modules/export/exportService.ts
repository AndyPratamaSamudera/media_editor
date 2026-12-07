import type { PDFDocumentProxy } from 'pdfjs-dist'
import { APP_NAME, MAX_CANVAS_PIXELS } from '../../config'
import { editorActions, useEditorStore } from '../../stores/editorStore'
import { getDisplayPages } from '../../stores/pages'
import { allSourceDocuments, getSourceDocument } from '../pdf-renderer/documentRegistry'
import { openPdfBytes, pdfjs } from '../pdf-renderer/pdfjs'
import { releaseCanvas } from '../pdf-renderer/renderPage'
import { textLayoutOf } from '../text-editor/measure'
import { ensureFontLoaded, fontUrl } from '../fonts/fontLoader'
import { getAsset } from '../image/assetStore'
import { buildPdf, type ExportResult, type RasterImage, type RedactionJob } from './buildPdf'

/**
 * Browser side of the export: collects the editor state and provides what
 * the engine needs from the browser — fonts, image bytes, text layout with
 * the same measurements as the screen, and pdf.js rendering for redaction.
 * Everything runs in this tab; nothing is uploaded.
 */

/** Resolution of pages that are converted to images (redaction, unreadable sources). */
export const RASTER_DPI = 300

export interface ExportRequest {
  /** Page ids to include, in document order; null = all pages. */
  pageIds: string[] | null
  removeCovered: boolean
  onProgress?: (stage: string) => void
}

const fontCache = new Map<string, Promise<Uint8Array>>()
function loadFont(file: string): Promise<Uint8Array> {
  let p = fontCache.get(file)
  if (!p) {
    p = fetch(fontUrl(file)).then(async (r) => {
      if (!r.ok) throw new Error(`Font ${file} could not be loaded (${r.status})`)
      return new Uint8Array(await r.arrayBuffer())
    })
    p.catch(() => fontCache.delete(file))
    fontCache.set(file, p)
  }
  return p
}

function rasterScale(viewWidth: number, viewHeight: number) {
  return Math.min(RASTER_DPI / 72, Math.sqrt(MAX_CANVAS_PIXELS / (viewWidth * viewHeight)))
}

async function encodeCanvas(canvas: HTMLCanvasElement): Promise<RasterImage> {
  const blob = (type: string, quality?: number) =>
    new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Encoding failed'))), type, quality))
  // Lossless PNG keeps text crisp; JPEG wins on photos and scans. Keep the smaller one.
  const [png, jpeg] = await Promise.all([blob('image/png'), blob('image/jpeg', 0.92)])
  const pick = png.size <= jpeg.size * 1.15 ? png : jpeg
  return { bytes: new Uint8Array(await pick.arrayBuffer()), mime: pick.type === 'image/png' ? 'image/png' : 'image/jpeg' }
}

/** Renders a page unrotated (user space), optionally without annotations. */
async function renderUnrotated(doc: PDFDocumentProxy, pageIndex: number, withAnnotations: boolean, paint?: (ctx: CanvasRenderingContext2D, toCanvas: (x: number, y: number) => [number, number]) => void): Promise<RasterImage> {
  const page = await doc.getPage(pageIndex + 1)
  const [x0, y0, x1, y1] = page.view
  const viewport = page.getViewport({ scale: rasterScale(x1 - x0, y1 - y0), rotation: 0 })
  const canvas = document.createElement('canvas')
  try {
    canvas.width = Math.max(1, Math.round(viewport.width))
    canvas.height = Math.max(1, Math.round(viewport.height))
    await page.render({
      canvas,
      viewport,
      background: '#ffffff',
      annotationMode: withAnnotations ? pdfjs.AnnotationMode.ENABLE : pdfjs.AnnotationMode.DISABLE,
    }).promise
    const ctx = canvas.getContext('2d')!
    paint?.(ctx, (x, y) => viewport.convertToViewportPoint(x, y) as [number, number])
    return await encodeCanvas(canvas)
  } finally {
    page.cleanup()
    releaseCanvas(canvas)
  }
}

async function renderRedacted(pdf: Uint8Array, jobs: RedactionJob[]): Promise<RasterImage[]> {
  const doc = await openPdfBytes(pdf).promise
  try {
    const out: RasterImage[] = []
    for (const job of jobs) {
      out.push(
        await renderUnrotated(doc, job.pageIndex, false, (ctx, toCanvas) => {
          for (const r of job.rects) {
            const [ax, ay] = toCanvas(r.box[0], r.box[1])
            const [bx, by] = toCanvas(r.box[2], r.box[3])
            // Whole pixels, rounded outwards: no anti-aliased remains of what is underneath.
            const left = Math.floor(Math.min(ax, bx))
            const top = Math.floor(Math.min(ay, by))
            ctx.fillStyle = r.color
            ctx.fillRect(left, top, Math.ceil(Math.max(ax, bx)) - left, Math.ceil(Math.max(ay, by)) - top)
          }
        }),
      )
    }
    return out
  } finally {
    void doc.destroy()
  }
}

async function renderSourcePage(docId: string, sourceIndex: number): Promise<RasterImage> {
  const source = getSourceDocument(docId)
  if (!source) throw new Error('Source document is no longer open')
  return renderUnrotated(source.proxy, sourceIndex, true)
}

export async function exportDocument(req: ExportRequest): Promise<ExportResult> {
  editorActions.stopEditing()
  const { elements } = useEditorStore.getState()
  const all = getDisplayPages()
  const wanted = req.pageIds ? new Set(req.pageIds) : null
  const pages = all.filter((p) => !wanted || wanted.has(p.ref.id))

  // Text must be measured with its real font, exactly as on screen.
  const ids = new Set(pages.map((p) => p.ref.id))
  await Promise.all(
    elements
      .filter((e) => e.type === 'text' && ids.has(e.pageId))
      .map((e) => (e.type === 'text' ? ensureFontLoaded(e.fontFamily, e.bold, e.italic) : null)),
  )

  return buildPdf({
    sources: allSourceDocuments().map((d) => ({ id: d.id, name: d.name, bytes: d.bytes, password: d.password })),
    pages: pages.map((p) => ({
      ref: p.ref,
      view: p.source.view,
      sourceRotation: p.source.rotation,
      baseWidth: p.baseWidth,
      baseHeight: p.baseHeight,
    })),
    elements,
    layout: textLayoutOf,
    loadFont,
    loadImage: async (assetId) => {
      const asset = getAsset(assetId)
      if (!asset) return undefined
      return { bytes: new Uint8Array(await asset.blob.arrayBuffer()), mime: asset.mime }
    },
    renderRedacted,
    renderSourcePage,
    producer: APP_NAME,
    removeCovered: req.removeCovered,
    onProgress: req.onProgress,
  })
}
