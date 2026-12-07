import * as pdfjs from 'pdfjs-dist'
import type { PDFDocumentLoadingTask, PDFDocumentProxy } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { displaySize } from './coordinates'
import type { PageInfo } from '../../types/pdf'
import { PdfLoadError } from './errors'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

const ASSET_BASE = `${import.meta.env.BASE_URL}pdfjs/`

export interface LoadedPdf {
  doc: PDFDocumentProxy
  pages: PageInfo[]
  /** True if the document was opened with a password. */
  encrypted: boolean
  pdfVersion: string | null
  title: string | null
}

export interface LoadOptions {
  password?: string
  onProgress?: (fraction: number) => void
  signal?: AbortSignal
}

/**
 * Opens a PDF with pdf.js.
 *
 * `bytes` is never handed to pdf.js directly: pdf.js transfers the buffer to
 * its worker, which would detach our copy. We pass a clone, so the original
 * upload stays byte-for-byte intact for the export engine.
 */
export async function loadPdf(bytes: Uint8Array, options: LoadOptions = {}): Promise<LoadedPdf> {
  let task: PDFDocumentLoadingTask | null = null
  const onAbort = () => void task?.destroy()
  options.signal?.addEventListener('abort', onAbort)
  try {
    task = pdfjs.getDocument({
      data: bytes.slice(),
      password: options.password,
      cMapUrl: `${ASSET_BASE}cmaps/`,
      cMapPacked: true,
      standardFontDataUrl: `${ASSET_BASE}standard_fonts/`,
      wasmUrl: `${ASSET_BASE}wasm/`,
      iccUrl: `${ASSET_BASE}iccs/`,
      // Security: never let font programs be compiled through eval/Function.
      isEvalSupported: false,
      enableXfa: false,
      // We have every byte in memory; no range requests needed.
      disableAutoFetch: true,
      disableStream: true,
    })
    if (options.onProgress) {
      task.onProgress = ({ loaded, total }: { loaded: number; total: number }) => {
        if (total > 0) options.onProgress?.(Math.min(1, loaded / total))
      }
    }

    const doc = await task.promise
    const pages = await readPageInfo(doc, options.signal)
    const meta = await doc.getMetadata().catch(() => null)
    const info = (meta?.info ?? {}) as Record<string, unknown>
    return {
      doc,
      pages,
      encrypted: Boolean(options.password),
      pdfVersion: typeof info.PDFFormatVersion === 'string' ? info.PDFFormatVersion : null,
      title: typeof info.Title === 'string' && info.Title.trim() ? info.Title.trim() : null,
    }
  } catch (error) {
    void task?.destroy()
    throw classifyError(error, Boolean(options.password), options.signal?.aborted)
  } finally {
    options.signal?.removeEventListener('abort', onAbort)
  }
}

/** Opens PDF bytes we produced ourselves (export preview / redaction rendering). */
export function openPdfBytes(bytes: Uint8Array): PDFDocumentLoadingTask {
  return pdfjs.getDocument({
    data: bytes.slice(),
    cMapUrl: `${ASSET_BASE}cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${ASSET_BASE}standard_fonts/`,
    wasmUrl: `${ASSET_BASE}wasm/`,
    iccUrl: `${ASSET_BASE}iccs/`,
    isEvalSupported: false,
    enableXfa: false,
    disableAutoFetch: true,
    disableStream: true,
  })
}

/**
 * Reads size and rotation of every page. Only page dictionaries are parsed
 * here (no content streams), so this is cheap even for long documents.
 */
async function readPageInfo(doc: PDFDocumentProxy, signal?: AbortSignal): Promise<PageInfo[]> {
  const pages: PageInfo[] = new Array(doc.numPages)
  const BATCH = 32
  for (let start = 0; start < doc.numPages; start += BATCH) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
    const end = Math.min(doc.numPages, start + BATCH)
    const batch = await Promise.all(
      Array.from({ length: end - start }, (_, i) => doc.getPage(start + i + 1)),
    )
    for (const page of batch) {
      const view = page.view.slice() as [number, number, number, number]
      const rotation = ((page.rotate % 360) + 360) % 360
      const { width, height } = displaySize(view, rotation)
      pages[page.pageNumber - 1] = {
        index: page.pageNumber - 1,
        width,
        height,
        rotation,
        view,
      }
    }
  }
  return pages
}

function classifyError(error: unknown, usedPassword: boolean, aborted?: boolean): PdfLoadError {
  if (error instanceof PdfLoadError) return error
  if (aborted) return new PdfLoadError('cancelled', 'Opening the document was cancelled.', { cause: error })

  const name = (error as { name?: string })?.name
  const message = String((error as { message?: string })?.message ?? error)

  if (name === 'PasswordException') {
    const code = (error as { code?: number }).code
    return code === pdfjs.PasswordResponses.INCORRECT_PASSWORD || usedPassword
      ? new PdfLoadError('password-incorrect', 'That password is not correct. Please try again.', { cause: error })
      : new PdfLoadError('password-required', 'This document is password protected.', { cause: error })
  }
  if (name === 'InvalidPDFException') {
    return new PdfLoadError(
      'invalid',
      'This file could not be read as a PDF. It may be damaged or incomplete. Try re-downloading or re-exporting it.',
      { cause: error },
    )
  }
  if (/encrypt|crypt|security handler/i.test(message)) {
    return new PdfLoadError(
      'unsupported-encryption',
      'This PDF uses an encryption method that is not supported in the browser.',
      { cause: error },
    )
  }
  if (error instanceof RangeError || /out of memory|allocation failed|array buffer allocation/i.test(message)) {
    return new PdfLoadError(
      'out-of-memory',
      'Your browser ran out of memory while opening this document. Close other tabs or try a smaller file.',
      { cause: error },
    )
  }
  return new PdfLoadError('unknown', 'Something went wrong while opening this PDF. The file may be damaged.', {
    cause: error,
  })
}

export { pdfjs }
