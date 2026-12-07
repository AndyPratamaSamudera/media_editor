import { useEffect } from 'react'
import { Info, MousePointerClick, X } from 'lucide-react'
import { useDocumentStore } from '../../stores/documentStore'
import { useViewStore } from '../../stores/viewStore'
import { useEditorStore } from '../../stores/editorStore'
import { useDisplayPages } from '../../stores/pages'
import { elementTitle } from './elementTitle'
import { ElementProperties } from './ElementProperties'
import { describePageSize, formatBytes } from '../../utils/format'

/**
 * Context panel. With nothing selected it describes the document and the
 * current page; element properties (text, image, signature…) plug in here
 * once editing tools exist.
 */
/** Properties of the selected element as a sheet over the bottom of the screen, for phones and tablets. */
export function PropertiesSheet() {
  const open = useViewStore((s) => s.propertiesSheetOpen)
  const selected = useEditorStore((s) => s.elements.find((e) => e.id === s.selectedId))
  // Closes with the selection, so the next element selected does not open it unasked.
  useEffect(() => {
    if (open && !selected) useViewStore.setState({ propertiesSheetOpen: false })
  }, [open, selected])
  if (!open || !selected) return null
  return (
    <aside
      aria-label="Properties"
      data-testid="properties-sheet"
      className="animate-pop scroll-thin absolute inset-x-0 bottom-0 z-30 max-h-[55%] overflow-y-auto rounded-t-2xl border-t border-line bg-surface shadow-pop lg:hidden"
    >
      <div className="sticky top-0 z-10 flex h-11 items-center justify-between border-b border-line bg-surface pr-2 pl-4">
        <h2 className="text-sm font-semibold">{elementTitle(selected)} properties</h2>
        <button
          type="button"
          aria-label="Close properties"
          data-testid="close-properties"
          onClick={() => useViewStore.setState({ propertiesSheetOpen: false })}
          className="flex h-9 w-9 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <ElementProperties el={selected} />
    </aside>
  )
}

export function PropertiesPanel() {
  const meta = useDocumentStore((s) => s.meta)
  const pages = useDisplayPages()
  const currentPage = useViewStore((s) => s.currentPage)
  const display = pages[currentPage]
  const page = display && { width: display.width, height: display.height, rotation: (display.source.rotation + display.ref.rotation) % 360 }
  const selected = useEditorStore((s) => s.elements.find((e) => e.id === s.selectedId))
  if (!meta) return null

  if (selected) {
    return (
      <aside aria-label="Properties" className="scroll-thin flex h-full w-72 flex-col overflow-y-auto border-l border-line bg-surface">
        <div className="flex h-11 shrink-0 items-center border-b border-line px-4">
          <h2 className="text-sm font-semibold">{elementTitle(selected)} properties</h2>
        </div>
        <ElementProperties el={selected} />
      </aside>
    )
  }

  return (
    <aside aria-label="Properties" className="scroll-thin flex h-full w-72 flex-col overflow-y-auto border-l border-line bg-surface">
      <div className="flex h-11 shrink-0 items-center border-b border-line px-4">
        <h2 className="text-sm font-semibold">Properties</h2>
      </div>

      <div className="m-4 flex gap-3 rounded-xl border border-dashed border-line bg-slate-50/70 p-4 text-sm text-muted">
        <MousePointerClick className="h-5 w-5 shrink-0 text-slate-400" />
        <p>
          Nothing selected. Choose <strong className="font-medium text-ink">Text</strong> and click on a page to type, or add an{' '}
          <strong className="font-medium text-ink">Image</strong>. Click an element to change it here.
        </p>
      </div>

      <Section title="Document">
        <Row label="Name" value={meta.fileName} />
        {meta.title && meta.title !== meta.fileName && <Row label="Title" value={meta.title} />}
        <Row label="File size" value={formatBytes(meta.fileSize)} />
        <Row label="Pages" value={String(pages.length)} />
        {pages.length !== meta.pageCount && <Row label="Pages in file" value={String(meta.pageCount)} />}
        {meta.pdfVersion && <Row label="PDF version" value={meta.pdfVersion} />}
        {meta.encrypted && <Row label="Protection" value="Password protected" />}
      </Section>

      {page && (
        <Section title={`Page ${currentPage + 1}`}>
          <Row label="Size" value={describePageSize(page.width, page.height)} />
          <Row label="Points" value={`${round(page.width)} × ${round(page.height)} pt`} />
          <Row label="Orientation" value={page.width > page.height ? 'Landscape' : page.width < page.height ? 'Portrait' : 'Square'} />
          {page.rotation !== 0 && <Row label="Rotation" value={`${page.rotation}°`} />}
        </Section>
      )}

      <p className="mt-auto flex gap-2 border-t border-line p-4 text-xs leading-relaxed text-muted">
        <Info className="h-3.5 w-3.5 shrink-0 translate-y-0.5" />
        Your file is processed in this browser tab only. Closing it clears the document from memory.
      </p>
    </aside>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-line px-4 py-4">
      <h3 className="mb-3 text-xs font-semibold tracking-wide text-muted uppercase">{title}</h3>
      <dl className="space-y-2 text-sm">{children}</dl>
    </section>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="shrink-0 text-muted">{label}</dt>
      <dd className="min-w-0 truncate text-right font-medium" title={value}>{value}</dd>
    </div>
  )
}

const round = (n: number) => Math.round(n * 10) / 10
