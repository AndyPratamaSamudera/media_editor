import { PdfLoadError } from '../pdf-renderer/errors'
import { hasPdfSignature, validatePdfFileMeta } from './validateFile'
import { releaseAll } from '../privacy/resourceRegistry'
import { clearRenderQueue } from '../pdf-renderer/renderScheduler'
import { editorActions } from '../../stores/editorStore'
import { ensureFontLoaded } from '../fonts/fontLoader'
import { signatureLibrary } from '../signature/signatureLibrary'
import { terminateImageWorker } from '../image/imageProcessor'
import { closeMarkDialog } from '../../stores/markDialogStore'
import { resetExport } from '../../stores/exportStore'
import { useDocumentStore } from '../../stores/documentStore'
import { viewActions } from '../../stores/viewStore'
import { registerDocument, releaseDocuments, getSourceDocument, MAIN_DOC_ID } from '../pdf-renderer/documentRegistry'
import { newPageId } from '../../stores/editorStore'

/**
 * Owns the lifetime of the open document. The pdf.js proxy and the original
 * bytes live here — outside React state — so they are never cloned, diffed or
 * accidentally serialised.
 */
interface Session {
  file: File
  /** The untouched upload. Never mutated; the export engine starts from it. */
  originalBytes: Uint8Array
  abort: AbortController
}

let session: Session | null = null

export function getOriginalBytes(): Uint8Array | null {
  return session ? (getSourceDocument(MAIN_DOC_ID)?.bytes ?? null) : null
}

export async function openFile(file: File): Promise<void> {
  closeDocument()

  const check = validatePdfFileMeta(file)
  if (!check.ok) {
    useDocumentStore.setState({ status: 'error', error: { code: 'not-pdf', message: check.message } })
    return
  }

  useDocumentStore.setState({ status: 'loading', progress: null, error: null, passwordError: null })

  let bytes: Uint8Array
  try {
    bytes = new Uint8Array(await file.arrayBuffer())
  } catch (error) {
    console.warn('Reading file failed', error)
    useDocumentStore.setState({
      status: 'error',
      error: { code: 'read-failed', message: `"${file.name}" could not be read. It may have been moved or deleted.` },
    })
    return
  }

  if (!hasPdfSignature(bytes)) {
    useDocumentStore.setState({
      status: 'error',
      error: { code: 'not-pdf', message: `"${file.name}" does not contain PDF data, even though its name ends in .pdf.` },
    })
    return
  }

  session = { file, originalBytes: bytes, abort: new AbortController() }
  await attemptLoad()
}

export async function submitPassword(password: string): Promise<void> {
  if (!session) return
  useDocumentStore.setState({ status: 'loading', passwordError: null })
  await attemptLoad(password)
}

async function attemptLoad(password?: string) {
  const current = session
  if (!current) return
  try {
    // pdf.js is loaded on demand: the landing page does not pay for it.
    const { loadPdf } = await import('../pdf-renderer/pdfjs')
    const loaded = await loadPdf(current.originalBytes, {
      password,
      signal: current.abort.signal,
      onProgress: (progress) => {
        if (session === current) useDocumentStore.setState({ progress })
      },
    })
    if (session !== current) {
      // The user closed or replaced the document while it was loading.
      void loaded.doc.destroy()
      return
    }
    registerDocument({ id: MAIN_DOC_ID, name: current.file.name, proxy: loaded.doc, bytes: current.originalBytes, pages: loaded.pages, password })
    editorActions.initPages(loaded.pages.map((p) => ({ id: newPageId(), docId: MAIN_DOC_ID, sourceIndex: p.index, rotation: 0 })))
    // Warm up the default text font so the first text box is measured correctly.
    void ensureFontLoaded('arial', false, false).catch(() => {})
    viewActions.reset()
    useDocumentStore.setState((s) => ({
      status: 'ready',
      progress: 1,
      meta: {
        fileName: current.file.name,
        fileSize: current.file.size,
        pageCount: loaded.pages.length,
        pdfVersion: loaded.pdfVersion,
        title: loaded.title,
        encrypted: loaded.encrypted,
      },
      error: null,
      passwordError: null,
      sessionId: s.sessionId + 1,
    }))
  } catch (error) {
    if (session !== current) return
    const err = error instanceof PdfLoadError ? error : new PdfLoadError('unknown', String(error))
    if (err.code === 'cancelled') return
    if (err.code === 'password-required' || err.code === 'password-incorrect') {
      useDocumentStore.setState({
        status: 'password',
        passwordError: err.code === 'password-incorrect' ? err.message : null,
      })
      return
    }
    // Do not log document details; the error code is enough to diagnose.
    console.warn(`PDF load failed: ${err.code}`)
    session = null
    useDocumentStore.setState({ status: 'error', error: { code: err.code, message: err.message } })
  }
}

/**
 * Closes the document and releases everything that held its content:
 * the pdf.js document and worker-side caches, rendered canvases, object URLs
 * and our reference to the original bytes.
 */
export function closeDocument() {
  const current = session
  session = null
  clearRenderQueue()
  if (current) {
    current.abort.abort()
  }
  releaseDocuments()
  editorActions.reset()
  signatureLibrary.clear()
  closeMarkDialog()
  resetExport() // drops the generated file, if any
  terminateImageWorker()
  releaseAll()
  viewActions.reset()
  useDocumentStore.setState({
    status: 'idle',
    progress: null,
    meta: null,
    error: null,
    passwordError: null,
  })
}

export function dismissError() {
  useDocumentStore.setState({ status: 'idle', error: null })
}
