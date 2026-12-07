import { create } from 'zustand'
import type { PDFDocument, PDFPageLeaf } from 'pdf-lib'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { Box } from '../pdf-editor/geometry'
import type { PageRef } from '../../types/pages'
import { getSourceDocument } from '../pdf-renderer/documentRegistry'
import { pdfToPageMatrix } from '../pdf-renderer/coordinates'
import { onRelease } from '../privacy/resourceRegistry'
import { MAX_CANVAS_PIXELS } from '../../config'
import { releaseCanvas } from '../pdf-renderer/renderPage'

/**
 * Images of the original pages that can be taken out and moved. The page's
 * content is read with pdf-lib (loaded on first use, from the same untouched
 * bytes the export uses — so both agree on which draw is which). Nothing is
 * changed in the source: moving an image records its draw on the page
 * (PageRef.lifted); the page is then shown from a one-page copy without it,
 * and the export cuts it from the file.
 */

export interface PageImage {
  drawIndex: number
  /** Where it is drawn, in the source page's space. */
  box: Box
  pixelWidth: number
  pixelHeight: number
}

type Entry = { status: 'loading' } | { status: 'ready'; images: PageImage[]; skipped: number } | { status: 'error' }

export const usePageImagesStore = create<{ entries: Record<string, Entry> }>(() => ({ entries: {} }))
export const pageImagesKey = (docId: string, sourceIndex: number) => `${docId}:${sourceIndex}`

/** Images smaller than this (points, both sides) are lines and dots, not pictures. */
const MIN_SIDE = 6

type Lib = typeof import('pdf-lib')
const libDocs = new Map<string, Promise<{ lib: Lib; doc: PDFDocument }>>()
const derived = new Map<string, Promise<{ proxy: PDFDocumentProxy; index: number }>>()
let registered = false

function ensureRegistered() {
  if (registered) return
  registered = true
  onRelease(() => {
    for (const p of derived.values()) void p.then((d) => d.proxy.destroy()).catch(() => {})
    derived.clear()
    libDocs.clear()
    usePageImagesStore.setState({ entries: {} })
    registered = false
  })
}

async function libDoc(docId: string) {
  ensureRegistered()
  let p = libDocs.get(docId)
  if (!p) {
    p = (async () => {
      const source = getSourceDocument(docId)
      if (!source) throw new Error('Source document is closed')
      const [lib, { loadSource }] = await Promise.all([import('pdf-lib'), import('../export/loadSource')])
      const { doc } = await loadSource(source.bytes, source.password ?? '')
      return { lib, doc }
    })()
    p.catch(() => libDocs.delete(docId))
    libDocs.set(docId, p)
  }
  return p
}

const leafOf = (doc: PDFDocument, index: number): PDFPageLeaf => doc.getPage(index).node

/** Reads the movable images of a source page (once). */
export async function loadPageImages(docId: string, sourceIndex: number): Promise<void> {
  const key = pageImagesKey(docId, sourceIndex)
  if (usePageImagesStore.getState().entries[key]) return
  const set = (e: Entry) => usePageImagesStore.setState((s) => ({ entries: { ...s.entries, [key]: e } }))
  set({ status: 'loading' })
  try {
    const [{ doc }, { pageContent, drawBox }] = await Promise.all([libDoc(docId), import('./pageContent')])
    const info = getSourceDocument(docId)?.pages[sourceIndex]
    if (!info) throw new Error('Page not found')
    const toPage = pdfToPageMatrix(info.view, info.rotation)
    const images: PageImage[] = []
    let skipped = 0
    for (const img of pageContent(doc.context, leafOf(doc, sourceIndex)).images) {
      const box = img.ref && !img.isMask ? drawBox(img.ctm, toPage) : null
      if (box && box.width < MIN_SIDE && box.height < MIN_SIDE) continue
      if (!box) {
        skipped++
        continue
      }
      images.push({ drawIndex: img.drawIndex, box, pixelWidth: img.pixelWidth, pixelHeight: img.pixelHeight })
    }
    set({ status: 'ready', images, skipped })
  } catch (error) {
    console.warn('Reading page images failed', (error as Error)?.name)
    set({ status: 'error' })
  }
}

async function render(bytes: Uint8Array, scaleFor: (w: number, h: number) => number): Promise<Blob> {
  const { openPdfBytes } = await import('../pdf-renderer/pdfjs')
  const pdf = await openPdfBytes(bytes).promise
  const canvas = document.createElement('canvas')
  try {
    const page = await pdf.getPage(1)
    const base = page.getViewport({ scale: 1 })
    const viewport = page.getViewport({ scale: scaleFor(base.width, base.height) })
    canvas.width = Math.max(1, Math.round(viewport.width))
    canvas.height = Math.max(1, Math.round(viewport.height))
    // Transparent background: the image's own transparency is kept. Our own
    // context, because pdf.js makes an opaque one (alpha: false) from a canvas.
    await page.render({ canvas: null, canvasContext: canvas.getContext('2d')!, viewport, background: 'rgba(0,0,0,0)' }).promise
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Encoding failed'))), 'image/png'))
  } finally {
    releaseCanvas(canvas)
    void pdf.destroy()
  }
}

/**
 * The picture of one image draw, at its own pixel size (capped), as PNG — for
 * showing it in the editor. Rendered by pdf.js from a one-image PDF, so every
 * colour space, filter and transparency mask is handled as in the page.
 */
export async function imagePixels(docId: string, sourceIndex: number, drawIndex: number): Promise<{ blob: Blob; width: number; height: number }> {
  const [{ lib, doc }, { pageContent }] = await Promise.all([libDoc(docId), import('./pageContent')])
  const img = pageContent(doc.context, leafOf(doc, sourceIndex)).images.find((i) => i.drawIndex === drawIndex)
  if (!img?.ref) throw new Error('Image not found')
  const tiny = await lib.PDFDocument.create()
  const ref = lib.PDFObjectCopier.for(doc.context, tiny.context).copy(img.ref)
  const w = Math.max(1, img.pixelWidth)
  const h = Math.max(1, img.pixelHeight)
  const page = tiny.addPage([w, h])
  page.node.set(lib.PDFName.of('Resources'), tiny.context.obj({ XObject: { Im: ref } }))
  page.node.set(lib.PDFName.of('Contents'), tiny.context.register(tiny.context.flateStream(`q ${w} 0 0 ${h} 0 0 cm /Im Do Q`)))
  const scale = (pw: number, ph: number) => Math.min(1, Math.sqrt(MAX_CANVAS_PIXELS / (pw * ph)))
  const blob = await render(await tiny.save(), scale)
  const s = scale(w, h)
  return { blob, width: Math.max(1, Math.round(w * s)), height: Math.max(1, Math.round(h * s)) }
}

/** The page to render for a PageRef that had images taken out: a one-page copy without them. */
export function liftedPageSource(ref: PageRef): Promise<{ proxy: PDFDocumentProxy; index: number }> {
  const lifted = [...(ref.lifted ?? [])].sort((a, b) => a - b)
  const key = `${ref.docId}:${ref.sourceIndex}:${lifted.join(',')}`
  let p = derived.get(key)
  if (!p) {
    p = (async () => {
      const [{ lib, doc }, { cutDraws }, { openPdfBytes }] = await Promise.all([libDoc(ref.docId), import('./pageContent'), import('../pdf-renderer/pdfjs')])
      const tiny = await lib.PDFDocument.create()
      const [page] = await tiny.copyPages(doc, [ref.sourceIndex])
      tiny.addPage(page)
      cutDraws(tiny.context, page.node, lifted)
      const proxy = await openPdfBytes(await tiny.save()).promise
      return { proxy, index: 0 }
    })()
    p.catch(() => derived.delete(key))
    derived.set(key, p)
  }
  return p
}
