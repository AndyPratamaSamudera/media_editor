import { create } from 'zustand'
import { getSourceDocument } from '../pdf-renderer/documentRegistry'
import { onRelease } from '../privacy/resourceRegistry'
import { groupLines, groupRuns, matchFont, type FontMatch, type PdfFontInfo, type TextBlock, type TextLine, type TextRun } from './textModel'

/** Text found on one source page, from the PDF itself or from OCR. */
export interface PageText {
  runs: TextRun[]
  lines: TextLine[]
  blocks: TextBlock[]
  fonts: Record<string, FontMatch>
  /** Visible characters in horizontal runs. */
  hasText: boolean
  /** Runs that are rotated/vertical; they are not offered for editing. */
  skippedRuns: number
  source: 'pdf' | 'ocr'
}

type Entry = { status: 'loading' } | { status: 'ready'; text: PageText } | { status: 'error' }

interface PageTextState {
  entries: Record<string, Entry>
}

export const usePageTextStore = create<PageTextState>(() => ({ entries: {} }))

export const pageTextKey = (docId: string, sourceIndex: number) => `${docId}:${sourceIndex}`

let registered = false
function ensureRegistered() {
  if (registered) return
  registered = true
  onRelease(() => {
    usePageTextStore.setState({ entries: {} })
    registered = false
  })
}

function setEntry(key: string, entry: Entry) {
  usePageTextStore.setState((s) => ({ entries: { ...s.entries, [key]: entry } }))
}

/** Replaces a page's text with OCR results (the PDF had none). */
export function setOcrText(docId: string, sourceIndex: number, runs: TextRun[]) {
  ensureRegistered()
  const lines = groupRuns(runs)
  const font = matchFont(null, 'sans-serif')
  setEntry(pageTextKey(docId, sourceIndex), {
    status: 'ready',
    text: { runs, lines, blocks: groupLines(lines, 'ocr'), fonts: { ocr: { ...font, original: 'Recognised text (font unknown)' } }, hasText: lines.length > 0, skippedRuns: 0, source: 'ocr' },
  })
}

/** Extracts (once) the text of a source page. Results land in usePageTextStore. */
export async function loadPageText(docId: string, sourceIndex: number): Promise<PageText | null> {
  ensureRegistered()
  const key = pageTextKey(docId, sourceIndex)
  const existing = usePageTextStore.getState().entries[key]
  if (existing?.status === 'ready') return existing.text
  if (existing?.status === 'loading') return waitFor(key)
  const doc = getSourceDocument(docId)
  if (!doc) return null
  setEntry(key, { status: 'loading' })
  try {
    const { pdfjs } = await import('../pdf-renderer/pdfjs')
    const page = await doc.proxy.getPage(sourceIndex + 1)
    const viewport = page.getViewport({ scale: 1 })
    const content = await page.getTextContent()
    // Fonts are resolved while the page renders; make sure that happened.
    await page.getOperatorList().catch(() => null)

    const runs: TextRun[] = []
    let skippedRuns = 0
    for (const item of content.items) {
      if (!('str' in item) || !item.str) continue
      const tx = pdfjs.Util.transform(viewport.transform, item.transform) as number[]
      const size = Math.hypot(tx[2], tx[3])
      const angle = (Math.atan2(tx[1], tx[0]) * 180) / Math.PI
      if (!size || Math.abs(angle) > 2) {
        if (item.str.trim()) skippedRuns++
        continue
      }
      const style = content.styles[item.fontName]
      if (style?.vertical) {
        skippedRuns++
        continue
      }
      runs.push({
        str: item.str,
        x: tx[4],
        baseline: tx[5],
        width: item.width * Math.hypot(viewport.transform[0], viewport.transform[1]),
        size,
        ascent: style?.ascent && style.ascent > 0.3 ? Math.min(style.ascent, 1.2) : 0.8,
        descent: style?.descent && style.descent < 0 ? Math.min(-style.descent, 0.6) : 0.2,
        fontName: item.fontName,
      })
    }

    const fonts: Record<string, FontMatch> = {}
    for (const name of new Set(runs.map((r) => r.fontName))) {
      fonts[name] = matchFont(readFontInfo(page.commonObjs, name), content.styles[name]?.fontFamily)
    }
    const lines = groupRuns(runs)
    const text: PageText = { runs, lines, blocks: groupLines(lines), fonts, hasText: lines.length > 0, skippedRuns, source: 'pdf' }
    // A PDF without text may already have been OCR'd meanwhile; keep that.
    const now = usePageTextStore.getState().entries[key]
    if (now?.status === 'ready') return now.text
    setEntry(key, { status: 'ready', text })
    return text
  } catch (error) {
    console.warn('Reading page text failed', (error as Error)?.name)
    setEntry(key, { status: 'error' })
    return null
  }
}

function waitFor(key: string): Promise<PageText | null> {
  return new Promise((resolve) => {
    const unsub = usePageTextStore.subscribe((s) => {
      const e = s.entries[key]
      if (!e || e.status === 'loading') return
      unsub()
      resolve(e.status === 'ready' ? e.text : null)
    })
  })
}

interface CommonObjs {
  has(id: string): boolean
  get(id: string): unknown
}

function readFontInfo(objs: CommonObjs, id: string): PdfFontInfo | null {
  try {
    if (!objs.has(id)) return null
    const f = objs.get(id) as { name?: string; bold?: boolean; italic?: boolean; black?: boolean; isMonospace?: boolean; isSerifFont?: boolean } | null
    if (!f?.name) return null
    return { name: f.name, bold: !!(f.bold || f.black), italic: !!f.italic, monospace: !!f.isMonospace, serif: !!f.isSerifFont }
  } catch {
    return null
  }
}
