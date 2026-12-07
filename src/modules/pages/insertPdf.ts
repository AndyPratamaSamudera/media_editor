import { hasPdfSignature, validatePdfFileMeta } from '../upload/validateFile'
import { PdfLoadError } from '../pdf-renderer/errors'
import { registerDocument } from '../pdf-renderer/documentRegistry'
import { editorActions, newPageId } from '../../stores/editorStore'
import { viewActions } from '../../stores/viewStore'
import { toast } from '../../stores/toastStore'

let insertedCount = 0

/**
 * Adds all pages of another PDF at `atIndex`. The file is read and rendered
 * in this tab like the main document; its bytes are kept for export.
 */
export async function insertPdfPages(file: File, atIndex: number): Promise<boolean> {
  const check = validatePdfFileMeta(file)
  if (!check.ok) return fail(check.message)
  let bytes: Uint8Array
  try {
    bytes = new Uint8Array(await file.arrayBuffer())
  } catch {
    return fail(`"${file.name}" could not be read.`)
  }
  if (!hasPdfSignature(bytes)) return fail(`"${file.name}" does not contain PDF data.`)
  try {
    const { loadPdf } = await import('../pdf-renderer/pdfjs')
    const loaded = await loadPdf(bytes)
    const id = `ins-${++insertedCount}`
    registerDocument({ id, name: file.name, proxy: loaded.doc, bytes, pages: loaded.pages })
    const refs = loaded.pages.map((p) => ({ id: newPageId(), docId: id, sourceIndex: p.index, rotation: 0 as const }))
    editorActions.insertPages(refs, atIndex)
    viewActions.goToPage(atIndex)
    toast(`Inserted ${refs.length} page${refs.length === 1 ? '' : 's'} from "${file.name}".`, 'success')
    return true
  } catch (error) {
    const code = error instanceof PdfLoadError ? error.code : 'unknown'
    if (code === 'password-required' || code === 'password-incorrect')
      return fail(`"${file.name}" is password protected. Inserting protected PDFs is not supported yet — open it on its own, or remove the password first.`)
    return fail(error instanceof PdfLoadError ? error.message : `"${file.name}" could not be opened as a PDF.`)
  }
}

function fail(message: string) {
  toast(message, 'error', 6000)
  return false
}

export function pickPdfToInsert(atIndex: number) {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = 'application/pdf,.pdf'
  input.addEventListener('change', () => {
    const file = input.files?.[0]
    if (file) void insertPdfPages(file, atIndex)
  })
  input.click()
}
