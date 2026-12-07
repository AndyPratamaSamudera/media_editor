import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { PageInfo } from '../../types/pdf'
import type { DisplayPage, PageRef } from '../../types/pages'

/**
 * The source PDFs of the session: the opened file ('main') plus any PDFs whose
 * pages were inserted. Their bytes are kept untouched for the export engine.
 */
export interface SourceDocument {
  id: string
  name: string
  proxy: PDFDocumentProxy
  bytes: Uint8Array
  pages: PageInfo[]
  /** Password the user opened the file with (needed to decrypt it for export). Memory only. */
  password?: string
}

export const MAIN_DOC_ID = 'main'

const docs = new Map<string, SourceDocument>()

export function registerDocument(doc: SourceDocument) {
  docs.set(doc.id, doc)
}

export function getSourceDocument(id: string): SourceDocument | undefined {
  return docs.get(id)
}

export function allSourceDocuments(): SourceDocument[] {
  return [...docs.values()]
}

/** Destroys every pdf.js document and forgets the bytes. */
export function releaseDocuments() {
  for (const d of docs.values()) void d.proxy.destroy()
  docs.clear()
}

export function displayPage(ref: PageRef): DisplayPage | null {
  const source = docs.get(ref.docId)?.pages[ref.sourceIndex]
  if (!source) return null
  const swap = ref.rotation === 90 || ref.rotation === 270
  return {
    ref,
    source,
    baseWidth: source.width,
    baseHeight: source.height,
    width: swap ? source.height : source.width,
    height: swap ? source.width : source.height,
  }
}

export function displayPages(refs: PageRef[]): DisplayPage[] {
  return refs.map(displayPage).filter((p): p is DisplayPage => p !== null)
}
