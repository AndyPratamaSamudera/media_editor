import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist'
import { MAX_CANVAS_PIXELS } from '../../config'
import type { PageRef } from '../../types/pages'
import { getSourceDocument } from './documentRegistry'

/**
 * Picks the canvas pixel density: device pixel ratio for crisp output, reduced
 * when the canvas would exceed MAX_CANVAS_PIXELS (deep zoom on large pages),
 * so a single page can never exhaust GPU / browser memory.
 */
export function computeOutputScale(cssWidth: number, cssHeight: number, devicePixelRatio: number): number {
  const ideal = Math.max(1, devicePixelRatio)
  const pixels = cssWidth * cssHeight * ideal * ideal
  if (pixels <= MAX_CANVAS_PIXELS) return ideal
  return Math.max(0.25, Math.sqrt(MAX_CANVAS_PIXELS / (cssWidth * cssHeight)))
}

export interface PageRenderJob {
  promise: Promise<HTMLCanvasElement>
  cancel: () => void
}

/**
 * Renders one page into a fresh canvas. The caller swaps it into the DOM only
 * when rendering finished, so the previous rendering stays visible meanwhile
 * (no white flash while zooming).
 */
export function renderPageToCanvas(
  doc: PDFDocumentProxy,
  pageIndex: number,
  scale: number,
  /** Rotation added by the user on top of the page's own /Rotate. */
  extraRotation = 0,
  devicePixelRatio = window.devicePixelRatio || 1,
): PageRenderJob {
  let task: RenderTask | null = null
  let cancelled = false
  const canvas = document.createElement('canvas')

  const promise = (async () => {
    const page = await doc.getPage(pageIndex + 1)
    if (cancelled) throw new RenderCancelled()
    const viewport = page.getViewport({ scale, rotation: (page.rotate + extraRotation) % 360 })
    const outputScale = computeOutputScale(viewport.width, viewport.height, devicePixelRatio)
    canvas.width = Math.max(1, Math.floor(viewport.width * outputScale))
    canvas.height = Math.max(1, Math.floor(viewport.height * outputScale))
    task = page.render({
      canvas,
      viewport,
      transform: outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : undefined,
      background: '#ffffff',
    })
    try {
      await task.promise
    } catch (error) {
      releaseCanvas(canvas)
      if (cancelled || (error as Error)?.name === 'RenderingCancelledException') throw new RenderCancelled()
      throw error
    }
    return canvas
  })()

  return {
    promise,
    cancel: () => {
      cancelled = true
      task?.cancel()
    },
  }
}

export class RenderCancelled extends Error {
  constructor() {
    super('Render cancelled')
    this.name = 'RenderCancelled'
  }
}

/** Frees a canvas' backing store immediately instead of waiting for GC. */
export function releaseCanvas(canvas: HTMLCanvasElement | null | undefined) {
  if (!canvas) return
  canvas.width = 0
  canvas.height = 0
  canvas.remove()
}

/**
 * Renders the page a PageRef shows. A page with images taken out of it
 * (`lifted`) is rendered from a copy without them (pdf-content/pageImages.ts).
 */
export function renderRefToCanvas(ref: PageRef, scale: number, extraRotation = 0): PageRenderJob {
  if (!ref.lifted?.length) {
    const doc = getSourceDocument(ref.docId)
    if (!doc) return { promise: Promise.reject(new Error('Source document is closed')), cancel: () => {} }
    return renderPageToCanvas(doc.proxy, ref.sourceIndex, scale, extraRotation)
  }
  let inner: PageRenderJob | null = null
  let cancelled = false
  const promise = import('../pdf-content/pageImages')
    .then((m) => m.liftedPageSource(ref))
    .then((src) => {
      if (cancelled) throw new RenderCancelled()
      inner = renderPageToCanvas(src.proxy, src.index, scale, extraRotation)
      return inner.promise
    })
  return {
    promise,
    cancel: () => {
      cancelled = true
      inner?.cancel()
    },
  }
}

/** Identifies what a PageRef renders (source page + what was taken out). */
export const renderKey = (ref: PageRef) => `${ref.docId}:${ref.sourceIndex}:${ref.lifted?.join(',') ?? ''}`
