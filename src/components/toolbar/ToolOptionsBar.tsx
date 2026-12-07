import { useEffect } from 'react'
import { Circle, Minus, MoveRight, ScanText, Square, X } from 'lucide-react'
import { useViewStore, viewActions, type ToolId, type ToolOptions } from '../../stores/viewStore'
import { useDisplayPages } from '../../stores/pages'
import { loadPageText, pageTextKey, usePageTextStore } from '../../modules/pdf-text/pageText'
import { recognizePage, useOcrStore } from '../../modules/ocr/ocr'
import { ColorInput, NumberInput, Segmented } from '../properties/fields'
import { Button } from '../common/Button'

const HINTS: Partial<Record<ToolId, string>> = {
  'edit-text':
    'Click text to edit it (the original stays in the file under a cover). Click an image (orange outline) to move, resize or delete it — it is really moved in the file.',
  text: 'Click on the page to add a text box.',
  draw: 'Draw on the page. Press Esc or V when done.',
  markup: 'Drag across text to mark it.',
  shapes: 'Drag on the page to draw. Hold Shift for squares, circles and 45° lines.',
  whiteout: 'Drag over an area to cover it. This is a visual cover, not redaction: the content underneath stays in the file.',
  redact: 'Mark what to remove. When you download, everything under the boxes is permanently deleted and those pages are saved as images.',
  note: 'Click on the page to place a note.',
  'move-area':
    'Drag a box around what you want to move (a table, a drawing…). It becomes a picture you can move; the old place is covered in white. Text in it can no longer be selected, and the original stays in the file under the cover.',
}

/** Options of the active creation tool, floating over the top of the document. */
export function ToolOptionsBar() {
  const tool = useViewStore((s) => s.activeTool)
  const o = useViewStore((s) => s.toolOptions)
  const hint = HINTS[tool]
  if (!hint) return null
  const set = (patch: Partial<ToolOptions>) => viewActions.setToolOptions(patch)

  return (
    <div className="pointer-events-none absolute inset-x-0 top-2 z-20 flex flex-col items-center gap-2 px-2">
      <div
        data-testid="tool-options"
        className="pointer-events-auto flex max-w-full flex-wrap items-center gap-2 rounded-xl border border-line bg-surface/95 px-2 py-1.5 text-sm shadow-pop backdrop-blur"
      >
        {tool === 'draw' && (
          <>
            <Segmented
              ariaLabel="Pen type"
              value={o.drawMode}
              onChange={(drawMode) => set({ drawMode })}
              options={[
                { value: 'pen', label: 'Pen', testId: 'draw-pen' },
                { value: 'highlighter', label: 'Highlighter', testId: 'draw-highlighter' },
              ]}
            />
            <Color value={o.drawMode === 'pen' ? o.penColor : o.highlighterColor} onChange={(c) => set(o.drawMode === 'pen' ? { penColor: c } : { highlighterColor: c })} />
            <Width value={o.drawMode === 'pen' ? o.penWidth : o.highlighterWidth} onChange={(v) => set(o.drawMode === 'pen' ? { penWidth: v } : { highlighterWidth: v })} />
          </>
        )}
        {tool === 'markup' && (
          <>
            <Segmented
              ariaLabel="Markup type"
              value={o.markupKind}
              onChange={(markupKind) => set({ markupKind })}
              options={[
                { value: 'highlight', label: 'Highlight', testId: 'markup-highlight' },
                { value: 'underline', label: 'Underline', testId: 'markup-underline' },
                { value: 'strikeout', label: 'Strikethrough', icon: <span className="line-through">Strike</span>, testId: 'markup-strikeout' },
              ]}
            />
            <Color value={o.markupColors[o.markupKind]} onChange={(c) => set({ markupColors: { ...o.markupColors, [o.markupKind]: c } })} />
          </>
        )}
        {tool === 'shapes' && (
          <>
            <Segmented
              ariaLabel="Shape"
              value={o.shapeKind}
              onChange={(shapeKind) => set({ shapeKind })}
              options={[
                { value: 'rect', label: 'Rectangle', icon: <Square className="h-4 w-4" />, testId: 'shape-rect' },
                { value: 'ellipse', label: 'Ellipse', icon: <Circle className="h-4 w-4" />, testId: 'shape-ellipse' },
                { value: 'line', label: 'Line', icon: <Minus className="h-4 w-4" />, testId: 'shape-line' },
                { value: 'arrow', label: 'Arrow', icon: <MoveRight className="h-4 w-4" />, testId: 'shape-arrow' },
              ]}
            />
            <Color value={o.shapeStroke} onChange={(c) => set({ shapeStroke: c })} />
            <Width value={o.shapeWidth} onChange={(v) => set({ shapeWidth: v })} />
            {(o.shapeKind === 'rect' || o.shapeKind === 'ellipse') && (
              <label className="flex items-center gap-1.5 text-xs text-muted">
                <input
                  type="checkbox"
                  checked={o.shapeFill !== null}
                  onChange={(e) => set({ shapeFill: e.target.checked ? '#ffffff' : null })}
                  className="h-4 w-4 accent-accent"
                />
                Fill
              </label>
            )}
            {o.shapeFill !== null && (o.shapeKind === 'rect' || o.shapeKind === 'ellipse') && <Color value={o.shapeFill} onChange={(c) => set({ shapeFill: c })} label="Fill colour" />}
          </>
        )}
        {tool === 'note' && <Color value={o.noteColor} onChange={(c) => set({ noteColor: c })} />}
        {tool === 'redact' && (
          <Segmented
            ariaLabel="Redact"
            value={o.redactMode}
            onChange={(redactMode) => set({ redactMode })}
            options={[
              { value: 'area', label: 'Area', testId: 'redact-area' },
              { value: 'text', label: 'Text', testId: 'redact-text' },
            ]}
          />
        )}
        <span className="max-w-md text-xs leading-snug text-muted" data-testid="tool-hint">
          {hint}
        </span>
        <Button size="sm" onClick={() => viewActions.setTool('select')} data-testid="tool-done">
          <X className="h-3.5 w-3.5" /> Done
        </Button>
      </div>
      {(tool === 'edit-text' || tool === 'markup' || (tool === 'redact' && o.redactMode === 'text')) && <PageTextStatus />}
    </div>
  )
}

function Color({ value, onChange, label = 'Colour' }: { value: string; onChange: (c: string) => void; label?: string }) {
  return (
    <span className="w-28">
      <ColorInput ariaLabel={label} value={value} onChange={onChange} testId="tool-color" />
    </span>
  )
}

function Width({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <span className="w-20">
      <NumberInput ariaLabel="Line width" testId="tool-width" value={value} min={0.5} max={60} step={0.5} suffix="pt" onCommit={(v) => onChange(v)} />
    </span>
  )
}

/** Tells the user when the current page has no text, and offers OCR. */
function PageTextStatus() {
  const pages = useDisplayPages()
  const current = useViewStore((s) => s.currentPage)
  const page = pages[current]
  const key = page ? pageTextKey(page.ref.docId, page.ref.sourceIndex) : ''
  const entry = usePageTextStore((s) => s.entries[key])
  const job = useOcrStore((s) => s.jobs[key])

  useEffect(() => {
    if (page) void loadPageText(page.ref.docId, page.ref.sourceIndex)
  }, [page])

  if (!page || !entry) return null
  if (job?.status === 'running') {
    return (
      <div className="pointer-events-auto flex items-center gap-3 rounded-xl border border-line bg-surface px-3 py-2 text-xs shadow-pop" role="status" data-testid="ocr-progress">
        <ScanText className="h-4 w-4 text-accent" />
        <span>
          {job.stage} page {current + 1}
        </span>
        <span className="h-1.5 w-32 overflow-hidden rounded-full bg-slate-100">
          <span className="block h-full bg-accent transition-[width]" style={{ width: `${Math.round(job.progress * 100)}%` }} />
        </span>
      </div>
    )
  }
  if (entry.status === 'error') {
    return <Banner>The text of page {current + 1} could not be read.</Banner>
  }
  if (entry.status !== 'ready') return null
  if (entry.text.source === 'ocr') {
    return (
      <Banner testId="ocr-done">
        Page {current + 1}: text recognised by OCR ({entry.text.lines.length} lines). Recognition can make mistakes, and the font is
        guessed — check edited text carefully.
      </Banner>
    )
  }
  if (entry.text.hasText) return null
  return (
    <Banner testId="no-text">
      <span>
        Page {current + 1} has no selectable text — it may be a scanned image.
        {job?.status === 'error' && <span className="block text-danger">{job.message}</span>}
        {job?.status === 'done' && job.words === 0 && <span className="block">No text was recognised on this page.</span>}
      </span>
      <Button size="sm" variant="primary" onClick={() => void recognizePage(page.ref.docId, page.ref.sourceIndex)} data-testid="run-ocr">
        <ScanText className="h-4 w-4" /> Recognise text
      </Button>
    </Banner>
  )
}

function Banner({ children, testId }: { children: React.ReactNode; testId?: string }) {
  return (
    <div
      data-testid={testId}
      className="pointer-events-auto flex max-w-lg items-center gap-3 rounded-xl border border-line bg-surface px-3 py-2 text-xs leading-snug shadow-pop"
    >
      {children}
    </div>
  )
}
