import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Download, FileCheck2, Info, ShieldCheck } from 'lucide-react'
import { Dialog } from '../common/Dialog'
import { Button } from '../common/Button'
import { Spinner } from '../common/Spinner'
import { ExportPreview } from './ExportPreview'
import { closeExport, useExportStore, type ExportOutput } from '../../stores/exportStore'
import { useEditorStore } from '../../stores/editorStore'
import { useDocumentStore } from '../../stores/documentStore'
import { exportFileName, formatPageRanges, parsePageRanges } from '../../modules/export/pageRanges'
import { createTrackedObjectUrl, revokeTrackedObjectUrl } from '../../modules/privacy/resourceRegistry'
import { toast } from '../../stores/toastStore'
import { cn } from '../../utils/cn'

const formatSize = (bytes: number) =>
  bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`

/** Export flow: choose pages and options → the file is built in this tab → preview it → download. */
export function ExportDialog() {
  const open = useExportStore((s) => s.open)
  const phase = useExportStore((s) => s.phase)
  return (
    <Dialog
      open={open}
      onClose={closeExport}
      dismissable={phase !== 'working'}
      title={phase === 'preview' ? 'Preview and download' : 'Download PDF'}
      className={cn('max-w-xl', phase === 'preview' && 'max-w-3xl')}
    >
      {open && phase === 'options' && <OptionsStep />}
      {open && phase === 'working' && <WorkingStep />}
      {open && phase === 'preview' && <PreviewStep />}
      {open && phase === 'error' && <ErrorStep />}
    </Dialog>
  )
}

function OptionsStep() {
  const pages = useEditorStore((s) => s.pages)
  const elements = useEditorStore((s) => s.elements)
  const meta = useDocumentStore((s) => s.meta)
  const initialPageIds = useExportStore((s) => s.initialPageIds)

  const initialRange = useMemo(() => {
    if (!initialPageIds) return ''
    return formatPageRanges(pages.flatMap((p, i) => (initialPageIds.includes(p.id) ? [i + 1] : [])))
  }, [initialPageIds, pages])
  const [mode, setMode] = useState<'all' | 'range'>(initialPageIds ? 'range' : 'all')
  const [range, setRange] = useState(initialRange)
  const numbers = mode === 'range' ? parsePageRanges(range, pages.length) : null
  const rangeInvalid = mode === 'range' && !numbers
  const defaultName = exportFileName(meta?.fileName ?? 'document.pdf', mode === 'range' && numbers && numbers.length < pages.length ? numbers : null)
  const [name, setName] = useState<string | null>(null)
  const fileName = (name ?? defaultName).trim()
  const [removeCovered, setRemoveCovered] = useState(false)

  const included = new Set(mode === 'all' ? pages.map((p) => p.id) : (numbers ?? []).map((n) => pages[n - 1].id))
  const mine = elements.filter((e) => included.has(e.pageId))
  const redactions = mine.filter((e) => e.type === 'shape' && e.role === 'redaction').length
  const covers = mine.filter((e) => e.type === 'shape' && (e.role === 'whiteout' || e.role === 'text-cover')).length
  const marks = mine.some((e) => e.type === 'image' && e.role !== 'image')

  const start = () => {
    if (rangeInvalid || !included.size) return
    const ids = mode === 'all' ? null : pages.filter((p) => included.has(p.id)).map((p) => p.id)
    void runExport(ids, removeCovered, fileName.toLowerCase().endsWith('.pdf') ? fileName : `${fileName}.pdf`)
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        start()
      }}
      className="space-y-5 text-sm"
    >
      <fieldset className="space-y-2">
        <legend className="mb-1 font-medium">Pages</legend>
        <label className="flex items-center gap-2">
          <input type="radio" name="pages" checked={mode === 'all'} onChange={() => setMode('all')} className="accent-accent" data-testid="export-all" />
          All pages ({pages.length})
        </label>
        <label className="flex items-center gap-2">
          <input type="radio" name="pages" checked={mode === 'range'} onChange={() => setMode('range')} className="accent-accent" data-testid="export-range-mode" />
          Only pages
          <input
            type="text"
            value={range}
            placeholder="e.g. 1-3, 5"
            onFocus={() => setMode('range')}
            onChange={(e) => setRange(e.target.value)}
            aria-label="Pages to download"
            aria-invalid={rangeInvalid}
            data-testid="export-range"
            className={cn('h-8 w-40 rounded-md border border-line px-2', rangeInvalid && range && 'border-danger')}
          />
        </label>
        {rangeInvalid && range && <p className="text-xs text-danger">Use page numbers from 1 to {pages.length}, like “1-3, 5”.</p>}
      </fieldset>

      <label className="block">
        <span className="mb-1 block font-medium">File name</span>
        <input
          type="text"
          value={name ?? defaultName}
          onChange={(e) => setName(e.target.value)}
          data-testid="export-filename"
          className="h-9 w-full rounded-md border border-line px-2"
        />
      </label>

      {covers > 0 && (
        <label className="flex items-start gap-2 rounded-lg border border-line p-3">
          <input type="checkbox" checked={removeCovered} onChange={(e) => setRemoveCovered(e.target.checked)} className="mt-0.5 accent-accent" data-testid="export-remove-covered" />
          <span>
            <span className="font-medium">Remove the original under edited text and whiteout</span>
            <span className="block text-xs leading-snug text-muted">
              Without this, the covered text is hidden but still in the file — anyone can copy or search it. With it, those pages are
              saved as images (like redaction), so their remaining original text can no longer be selected.
            </span>
          </span>
        </label>
      )}

      <ul className="space-y-2 text-xs leading-snug">
        {redactions > 0 && (
          <Notice tone="info" testId="notice-redaction">
            {redactions} {redactions === 1 ? 'area is' : 'areas are'} marked for redaction. Everything underneath is permanently removed; the
            affected pages are saved as images at 300 dpi. Your own additions stay selectable on top.
          </Notice>
        )}
        {covers > 0 && !removeCovered && (
          <Notice tone="warn" testId="notice-covers">
            Whiteout and edited PDF text only cover the original. The covered text stays in the file.
          </Notice>
        )}
        {meta?.encrypted && (
          <Notice tone="warn" testId="notice-encrypted">
            This PDF is password-protected. The downloaded copy will not have a password.
          </Notice>
        )}
        {marks && (
          <Notice tone="info">Signatures and stamps are added as images. They are not digital (cryptographic) signatures.</Notice>
        )}
        <Notice tone="ok">
          Created in this browser tab — nothing is uploaded. No watermark, no account, free.
        </Notice>
      </ul>

      <div className="flex justify-end gap-2">
        <Button onClick={closeExport}>Cancel</Button>
        <Button type="submit" variant="primary" disabled={rangeInvalid || !included.size || !fileName} data-testid="export-create">
          <FileCheck2 className="h-4 w-4" /> Create PDF
        </Button>
      </div>
    </form>
  )
}

async function runExport(pageIds: string[] | null, removeCovered: boolean, fileName: string) {
  useExportStore.setState({ phase: 'working', stage: 'Preparing', error: null })
  try {
    const { exportDocument } = await import('../../modules/export/exportService')
    const result = await exportDocument({
      pageIds,
      removeCovered,
      onProgress: (stage) => useExportStore.setState({ stage }),
    })
    if (!useExportStore.getState().open) return
    useExportStore.setState({ phase: 'preview', output: { ...result, fileName } })
  } catch (error) {
    // Error names only: never document content.
    console.warn('Export failed', (error as Error)?.name)
    if (!useExportStore.getState().open) return
    const oom = error instanceof RangeError || /memory|allocation/i.test(String((error as Error)?.message))
    useExportStore.setState({
      phase: 'error',
      error: oom
        ? 'The browser ran out of memory while creating the PDF. Close other tabs, or download fewer pages at a time.'
        : `The PDF could not be created${(error as Error)?.message ? `: ${(error as Error).message}` : '.'}`,
    })
  }
}

function WorkingStep() {
  const stage = useExportStore((s) => s.stage)
  return (
    <div className="flex items-center gap-3 py-6 text-sm" role="status" data-testid="export-working">
      <Spinner />
      <span>{stage}…</span>
    </div>
  )
}

function download(out: ExportOutput) {
  const url = createTrackedObjectUrl(new Blob([out.bytes as BlobPart], { type: 'application/pdf' }))
  const a = document.createElement('a')
  a.href = url
  a.download = out.fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  // The browser reads the blob when the download starts; release it afterwards.
  setTimeout(() => revokeTrackedObjectUrl(url), 60_000)
  const { elements, pages } = useEditorStore.getState()
  useExportStore.setState({ downloaded: { elements, pages, at: Date.now(), fileName: out.fileName } })
  toast(`Downloaded ${out.fileName}`)
}

function PreviewStep() {
  const out = useExportStore((s) => s.output)!
  const r = out.report
  const pageList = (pages: number[]) => (pages.length === 1 ? `Page ${pages[0]}` : `Pages ${formatPageRanges(pages)}`)

  // Ctrl+S / Ctrl+Enter downloads from the preview.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'Enter')) {
        e.preventDefault()
        e.stopPropagation()
        download(out)
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [out])

  return (
    <div className="space-y-4 text-sm">
      <p className="text-muted" data-testid="export-summary">
        <span className="font-medium text-ink">{out.fileName}</span> · {r.pageCount} {r.pageCount === 1 ? 'page' : 'pages'} ·{' '}
        <span data-testid="export-size">{formatSize(out.bytes.length)}</span>
      </p>
      <ul className="space-y-2 text-xs leading-snug" data-testid="export-report">
        {r.redactedPages.length > 0 && (
          <Notice tone="ok" testId="report-redacted">
            {pageList(r.redactedPages)} redacted: saved as images with the marked areas removed. Check below that everything you wanted
            removed is covered.
          </Notice>
        )}
        {r.imageOnlySources.map((s) => (
          <Notice key={s.name} tone="warn">
            Pages from “{s.name}” were saved as images: {s.reason}
          </Notice>
        ))}
        {r.decrypted && (
          <Notice tone="warn" testId="report-decrypted">
            The original was password-protected. This copy is not.
          </Notice>
        )}
        {r.restrictions.length > 0 && (
          <Notice tone="warn" testId="report-restrictions">
            The author of this PDF restricted {r.restrictions.join(', ')}. Make sure you are allowed to change and share it.
          </Notice>
        )}
        {r.signatureInvalidated && (
          <Notice tone="warn" testId="report-signature">
            The original carried a digital signature. Any change invalidates it: viewers will show it as broken or no longer valid.
          </Notice>
        )}
        {r.missingCharacters.length > 0 && (
          <Notice tone="warn" testId="report-missing">
            These characters are not in the chosen fonts and appear as empty boxes: {r.missingCharacters.join(' ')}
          </Notice>
        )}
      </ul>
      <div className="scroll-thin max-h-[55vh] overflow-y-auto rounded-xl bg-workspace p-4">
        <ExportPreview bytes={out.bytes} />
      </div>
      <div className="flex justify-between gap-2">
        <Button onClick={() => useExportStore.setState({ phase: 'options', output: null })}>Back</Button>
        <Button variant="primary" onClick={() => download(out)} data-testid="export-download">
          <Download className="h-4 w-4" /> Download PDF
        </Button>
      </div>
    </div>
  )
}

function ErrorStep() {
  const error = useExportStore((s) => s.error)
  return (
    <div className="space-y-4 text-sm">
      <p role="alert" className="flex gap-2 rounded-lg bg-red-50 p-3 text-red-900" data-testid="export-error">
        <AlertTriangle className="h-4 w-4 shrink-0" />
        <span>
          {error} Your document and edits are unchanged; you can keep editing and try again.
        </span>
      </p>
      <div className="flex justify-end gap-2">
        <Button onClick={closeExport}>Close</Button>
        <Button variant="primary" onClick={() => useExportStore.setState({ phase: 'options', error: null })}>
          Back
        </Button>
      </div>
    </div>
  )
}

function Notice({ tone, children, testId }: { tone: 'info' | 'warn' | 'ok'; children: React.ReactNode; testId?: string }) {
  const Icon = tone === 'warn' ? AlertTriangle : tone === 'ok' ? ShieldCheck : Info
  return (
    <li
      data-testid={testId}
      className={cn(
        'flex gap-2 rounded-lg p-2.5',
        tone === 'warn' && 'bg-amber-50 text-amber-900',
        tone === 'info' && 'bg-slate-50 text-slate-700',
        tone === 'ok' && 'bg-emerald-50 text-emerald-900',
      )}
    >
      <Icon className="mt-px h-3.5 w-3.5 shrink-0" />
      <span>{children}</span>
    </li>
  )
}
