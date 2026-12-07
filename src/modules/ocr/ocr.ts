import { create } from 'zustand'
import type { Worker as TesseractWorker } from 'tesseract.js'
import { getSourceDocument } from '../pdf-renderer/documentRegistry'
import { releaseCanvas, renderPageToCanvas } from '../pdf-renderer/renderPage'
import { onRelease } from '../privacy/resourceRegistry'
import { MAX_CANVAS_PIXELS } from '../../config'
import { pageTextKey, setOcrText } from '../pdf-text/pageText'
import type { TextRun } from '../pdf-text/textModel'

/**
 * Text recognition for pages without a text layer (scans, photos).
 * Runs Tesseract (LSTM engine) in a Web Worker in this tab. The engine and
 * the English + Indonesian language models are served from this site
 * (public/tesseract) and are not cached elsewhere; the page image never leaves the browser.
 */
export const OCR_LANGUAGES = 'eng+ind'
const OCR_DPI = 300

type Job = { status: 'running'; progress: number; stage: string } | { status: 'done'; words: number } | { status: 'error'; message: string }

export const useOcrStore = create<{ jobs: Record<string, Job> }>(() => ({ jobs: {} }))
const setJob = (key: string, job: Job) => useOcrStore.setState((s) => ({ jobs: { ...s.jobs, [key]: job } }))

let workerPromise: Promise<TesseractWorker> | null = null
let currentKey: string | null = null
let registered = false

function assetUrl(path: string) {
  return new URL(`${import.meta.env.BASE_URL}tesseract/${path}`, window.location.href).href
}

async function getWorker(): Promise<TesseractWorker> {
  if (!registered) {
    registered = true
    // Closing the document stops recognition and frees the engine.
    onRelease(() => {
      void terminateOcr()
      useOcrStore.setState({ jobs: {} })
      registered = false
    })
  }
  workerPromise ??= (async () => {
    const { createWorker, OEM } = await import('tesseract.js')
    return createWorker(OCR_LANGUAGES, OEM.LSTM_ONLY, {
      workerPath: assetUrl('worker.min.js'),
      corePath: assetUrl(''),
      langPath: assetUrl('lang'),
      cacheMethod: 'none',
      gzip: true,
      workerBlobURL: false,
      legacyCore: false,
      legacyLang: false,
      logger: (m: { status: string; progress: number }) => {
        if (!currentKey) return
        const loading = m.status !== 'recognizing text'
        // Loading the engine/models counts as the first 30 %.
        setJob(currentKey, { status: 'running', stage: loading ? 'Loading text recognition…' : 'Recognising text…', progress: loading ? m.progress * 0.3 : 0.3 + m.progress * 0.7 })
      },
    })
  })()
  try {
    return await workerPromise
  } catch (error) {
    workerPromise = null
    throw error
  }
}

export async function terminateOcr() {
  const w = workerPromise
  workerPromise = null
  currentKey = null
  if (w) await w.then((worker) => worker.terminate()).catch(() => {})
}

let queue: Promise<unknown> = Promise.resolve()

/** Recognises the text of a source page; the result becomes the page's text (editable, markable). */
export function recognizePage(docId: string, sourceIndex: number): Promise<boolean> {
  const key = pageTextKey(docId, sourceIndex)
  const existing = useOcrStore.getState().jobs[key]
  if (existing?.status === 'running') return Promise.resolve(false)
  setJob(key, { status: 'running', progress: 0, stage: 'Waiting…' })
  const run = queue.then(() => doRecognize(docId, sourceIndex, key))
  queue = run.catch(() => {})
  return run
}

async function doRecognize(docId: string, sourceIndex: number, key: string): Promise<boolean> {
  const doc = getSourceDocument(docId)
  const info = doc?.pages[sourceIndex]
  if (!doc || !info) return false
  let canvas: HTMLCanvasElement | null = null
  try {
    currentKey = key
    setJob(key, { status: 'running', progress: 0, stage: 'Loading text recognition…' })
    const worker = await getWorker()
    const scale = Math.min(OCR_DPI / 72, Math.sqrt(MAX_CANVAS_PIXELS / (info.width * info.height)))
    canvas = await renderPageToCanvas(doc.proxy, sourceIndex, scale, 0, 1).promise
    const result = await worker.recognize(canvas, {}, { blocks: true, text: false })
    const runs = wordsToRuns(result.data.blocks ?? [], scale)
    setOcrText(docId, sourceIndex, runs)
    setJob(key, { status: 'done', words: runs.length })
    return true
  } catch (error) {
    console.warn('OCR failed', (error as Error)?.name)
    setJob(key, { status: 'error', message: 'Text recognition failed. The page may be too large, or this browser lacks WebAssembly support.' })
    return false
  } finally {
    releaseCanvas(canvas)
    if (currentKey === key) currentKey = null
  }
}

interface OcrBox {
  x0: number
  y0: number
  x1: number
  y1: number
}
interface OcrBlock {
  paragraphs: { lines: { words: { text: string; confidence: number; bbox: OcrBox }[]; baseline: OcrBox; bbox: OcrBox; rowAttributes?: { rowHeight: number } }[] }[]
}

/** Tesseract words (pixels of the rendered page) → text runs in page space. */
export function wordsToRuns(blocks: OcrBlock[], scale: number): TextRun[] {
  const runs: TextRun[] = []
  for (const block of blocks)
    for (const para of block.paragraphs)
      for (const line of para.lines) {
        const b = line.baseline
        const slope = b.x1 !== b.x0 ? (b.y1 - b.y0) / (b.x1 - b.x0) : 0
        for (const w of line.words) {
          const text = w.text.trim()
          if (!text || w.confidence < 20) continue
          const mid = (w.bbox.x0 + w.bbox.x1) / 2
          const baseline = b.y0 + (mid - b.x0) * slope
          const rowHeight = line.rowAttributes?.rowHeight ?? 0
          const sizePx = rowHeight > 0 ? rowHeight : Math.max(1, (baseline - line.bbox.y0) / 0.75)
          runs.push({
            str: text,
            x: w.bbox.x0 / scale,
            baseline: baseline / scale,
            width: (w.bbox.x1 - w.bbox.x0) / scale,
            size: sizePx / scale,
            ascent: 0.8,
            descent: 0.2,
            fontName: 'ocr',
          })
        }
      }
  return runs
}
