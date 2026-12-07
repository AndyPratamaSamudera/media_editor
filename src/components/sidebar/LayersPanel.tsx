import { useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import {
  ArrowDown,
  ArrowUp,
  Circle,
  EyeOff,
  FileText,
  GripVertical,
  Highlighter,
  Image as ImageIcon,
  Minus,
  PenLine,
  Pencil,
  Square,
  Stamp,
  StickyNote,
  Type,
  X,
} from 'lucide-react'
import { editorActions, useEditorStore } from '../../stores/editorStore'
import { useViewStore, viewActions } from '../../stores/viewStore'
import { useDisplayPages } from '../../stores/pages'
import { getAsset } from '../../modules/image/assetStore'
import { LAYER_GROUP_NAMES, layerGroupOf, paintOrder, type LayerGroup } from '../../modules/pdf-editor/layers'
import { elementTitle } from '../properties/elementTitle'
import { IconButton } from '../common/IconButton'
import type { EditorElement } from '../../types/elements'
import { cn } from '../../utils/cn'

/**
 * Everything placed on one page, top layer first — the order it is painted in
 * the editor and in the downloaded file. Objects can be reordered by dragging
 * or with the arrow buttons; redactions and comments are fixed groups (see
 * modules/pdf-editor/layers.ts for why).
 */
export function LayersPanel({ onClose }: { onClose?: () => void }) {
  const pages = useDisplayPages()
  const currentPage = useViewStore((s) => s.currentPage)
  const selectedId = useEditorStore((s) => s.selectedId)
  const selectedPage = useEditorStore((s) => s.elements.find((e) => e.id === s.selectedId)?.pageId)
  // The page of the selection, else the page in view.
  const pageIndex = Math.max(0, selectedPage ? pages.findIndex((p) => p.ref.id === selectedPage) : Math.min(currentPage, pages.length - 1))
  const page = pages[pageIndex]
  const pageId = page?.ref.id
  const elements = useEditorStore(useShallow((s) => s.elements.filter((e) => e.pageId === pageId)))
  const ordered = paintOrder(elements)
  const groups = ([2, 1, 0] as LayerGroup[])
    .map((g) => ({ g, items: ordered.filter((e) => layerGroupOf(e) === g).reverse() }))
    .filter((x) => x.items.length)
  const [drag, setDrag] = useState<{ id: string; group: LayerGroup } | null>(null)
  const [drop, setDrop] = useState<{ id: string; after: boolean } | null>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const onDrop = () => {
    if (!drag || !drop || drop.id === drag.id) return
    const items = groups.find((x) => x.g === drag.group)!.items // top first
    const rest = items.filter((e) => e.id !== drag.id)
    const at = rest.findIndex((e) => e.id === drop.id) + (drop.after ? 1 : 0)
    // Rows are top first; positions in the group count from the bottom.
    editorActions.moveLayer(drag.id, rest.length - at)
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-11 shrink-0 items-center justify-between border-b border-line pr-2 pl-4">
        <h2 className="text-sm font-semibold">
          Layers <span className="font-normal text-muted">· page {pageIndex + 1}</span>
        </h2>
        {onClose && (
          <IconButton label="Close layers panel" onClick={onClose}>
            <X className="h-4 w-4" />
          </IconButton>
        )}
      </div>
      <div ref={listRef} className="scroll-thin flex-1 overflow-y-auto px-2 py-2" data-testid="layers" aria-label={`Layers of page ${pageIndex + 1}, top first`}>
        {!ordered.length && <p className="px-2 py-3 text-xs leading-snug text-muted">Nothing has been added to this page yet.</p>}
        {groups.map(({ g, items }) => (
          <section key={g} className="mb-2" aria-label={LAYER_GROUP_NAMES[g]}>
            {groups.length > 1 || g !== 1 ? (
              <h3 className="px-2 pt-1 pb-1 text-[11px] font-semibold tracking-wide text-muted uppercase">{LAYER_GROUP_NAMES[g]}</h3>
            ) : null}
            <ol>
              {items.map((el, i) => (
                <li
                  key={el.id}
                  data-layer-id={el.id}
                  draggable={items.length > 1}
                  onDragStart={(e) => {
                    setDrag({ id: el.id, group: g })
                    e.dataTransfer.effectAllowed = 'move'
                    e.dataTransfer.setData('application/x-layer-id', el.id)
                  }}
                  onDragOver={(e) => {
                    if (!drag || drag.group !== g) return
                    e.preventDefault()
                    const r = e.currentTarget.getBoundingClientRect()
                    setDrop({ id: el.id, after: e.clientY > r.top + r.height / 2 })
                  }}
                  onDrop={(e) => {
                    e.preventDefault()
                    onDrop()
                    setDrag(null)
                    setDrop(null)
                  }}
                  onDragEnd={() => {
                    setDrag(null)
                    setDrop(null)
                  }}
                  className={cn(
                    'group relative flex items-center gap-1 rounded-md py-0.5 pr-0.5 pl-1 text-sm',
                    el.id === selectedId ? 'bg-accent/10 text-ink' : 'hover:bg-slate-100',
                  )}
                >
                  {drop?.id === el.id && drag && drag.id !== el.id && (
                    <span className={cn('absolute inset-x-1 h-0.5 rounded bg-accent', drop.after ? '-bottom-px' : '-top-px')} />
                  )}
                  {items.length > 1 && <GripVertical className="h-3.5 w-3.5 shrink-0 cursor-grab text-slate-300" aria-hidden />}
                  <button
                    type="button"
                    className="flex min-w-0 flex-1 items-center gap-2 py-1 text-left"
                    onClick={() => {
                      editorActions.stopEditing()
                      editorActions.select(el.id)
                      if (pageIndex !== currentPage) viewActions.goToPage(pageIndex)
                    }}
                    aria-current={el.id === selectedId ? 'true' : undefined}
                    data-testid="layer-row"
                  >
                    <LayerIcon el={el} />
                    <span className="min-w-0 flex-1 truncate">
                      {elementTitle(el)}
                      {detail(el) && <span className="text-muted"> · {detail(el)}</span>}
                    </span>
                  </button>
                  {items.length > 1 && (
                    <span className="flex shrink-0 opacity-60 group-hover:opacity-100">
                      <LayerButton label="Move up" disabled={i === 0} onClick={() => editorActions.reorder(el.id, 'forward')} testId="layer-up">
                        <ArrowUp className="h-3.5 w-3.5" />
                      </LayerButton>
                      <LayerButton label="Move down" disabled={i === items.length - 1} onClick={() => editorActions.reorder(el.id, 'backward')} testId="layer-down">
                        <ArrowDown className="h-3.5 w-3.5" />
                      </LayerButton>
                    </span>
                  )}
                </li>
              ))}
            </ol>
            {g === 2 && <p className="px-2 pt-0.5 text-[11px] leading-snug text-muted">Shown above everything else, also in PDF viewers.</p>}
            {g === 0 && <p className="px-2 pt-0.5 text-[11px] leading-snug text-muted">Applied first; what you add is drawn over them.</p>}
          </section>
        ))}
        <div className="mt-1 flex items-center gap-2 rounded-md border border-dashed border-line px-2 py-2 text-xs text-muted" data-testid="layer-original">
          <FileText className="h-4 w-4 shrink-0" />
          Original page content (bottom)
        </div>
      </div>
    </div>
  )
}

function LayerButton({ label, onClick, disabled, testId, children }: { label: string; onClick: () => void; disabled?: boolean; testId: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      data-testid={testId}
      className="flex h-6 w-6 items-center justify-center rounded text-slate-500 hover:bg-white hover:text-ink disabled:pointer-events-none disabled:opacity-30 pointer-coarse:h-8 pointer-coarse:w-8"
    >
      {children}
    </button>
  )
}

function detail(el: EditorElement): string {
  if (el.type === 'text') return el.text.split('\n')[0].slice(0, 40)
  if (el.type === 'note') return el.text.slice(0, 40)
  return ''
}

function LayerIcon({ el }: { el: EditorElement }) {
  const cls = 'h-4 w-4 shrink-0 text-slate-500'
  // Images: a small preview tells two stamps or pictures apart.
  const asset = el.type === 'image' ? getAsset(el.assetId) : undefined
  if (asset) return <img src={asset.url} alt="" draggable={false} className="h-6 w-6 shrink-0 rounded-sm border border-line bg-white object-contain" />
  switch (el.type) {
    case 'text':
      return <Type className={cls} />
    case 'image':
      return el.role === 'signature' ? <PenLine className={cls} /> : el.role === 'stamp' ? <Stamp className={cls} /> : <ImageIcon className={cls} />
    case 'shape':
      return el.role === 'redaction' ? <EyeOff className={cls} /> : el.shape === 'ellipse' ? <Circle className={cls} /> : <Square className={cls} />
    case 'line':
      return <Minus className={cls} />
    case 'ink':
      return <Pencil className={cls} />
    case 'markup':
      return <Highlighter className={cls} />
    case 'note':
      return <StickyNote className={cls} />
  }
}
