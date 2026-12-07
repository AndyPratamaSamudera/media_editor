import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { ArrowDown, ArrowUp, Copy, FileOutput, FilePlus2, RotateCcw, RotateCw, Trash2, X } from 'lucide-react'
import { useViewStore, viewActions } from '../../stores/viewStore'
import { editorActions, useEditorStore } from '../../stores/editorStore'
import { useFontStore } from '../../modules/fonts/fontLoader'
import { layerTransform } from '../../modules/pdf-renderer/pageRotation'
import { ElementView } from '../editor/elements/ElementView'
import { paintOrder } from '../../modules/pdf-editor/layers'
import { useDisplayPages } from '../../stores/pages'
import { getCachedThumbnail, renderThumbnail } from '../../modules/pdf-renderer/thumbnails'
import { RenderCancelled, renderKey } from '../../modules/pdf-renderer/renderPage'
import { dropIndexAmongRest, nextPageSelection } from '../../modules/pages/pageSelection'
import { pickPdfToInsert } from '../../modules/pages/insertPdf'
import { IconButton } from '../common/IconButton'
import { toast } from '../../stores/toastStore'
import { openExport } from '../../stores/exportStore'
import type { DisplayPage } from '../../types/pages'
import { cn } from '../../utils/cn'

const THUMB_WIDTH = 132
/** Vertical space around a thumbnail: padding, gap and the page-number label. */
const ITEM_CHROME = 38
const LIST_PADDING = 12
/** Thumbnails kept mounted above and below the visible part of the list, in px. */
const OVERSCAN = 1500

const thumbHeight = (p: DisplayPage) => (THUMB_WIDTH * p.height) / p.width

export function PagesPanel({ onClose }: { onClose?: () => void }) {
  const pages = useDisplayPages()
  const currentPage = useViewStore((s) => s.currentPage)
  const listRef = useRef<HTMLDivElement>(null)
  const [picked, setPicked] = useState<{ ids: Set<string>; anchor: string | null }>({ ids: new Set(), anchor: null })
  const [drop, setDrop] = useState<number | null>(null)
  const dragIds = useRef<Set<string> | null>(null)

  const order = useMemo(() => pages.map((p) => p.ref.id), [pages])
  // Selection only ever names pages that still exist (undo can remove them).
  const selected = useMemo(() => new Set([...picked.ids].filter((id) => order.includes(id))), [picked.ids, order])
  const selectedList = order.filter((id) => selected.has(id))

  // Only the thumbnails near the visible part of the list are mounted: a
  // 1,000-page document would otherwise keep 1,000 items in the DOM and
  // re-render them all on every page change while scrolling.
  const tops = useMemo(() => {
    const t: number[] = []
    let y = LIST_PADDING
    for (const p of pages) {
      t.push(y)
      y += thumbHeight(p) + ITEM_CHROME
    }
    t.push(y + LIST_PADDING)
    return t
  }, [pages])
  const [win, setWin] = useState({ top: 0, height: 800 })
  const measure = useCallback(() => {
    const el = listRef.current
    if (el) setWin((w) => (w.top === el.scrollTop && w.height === el.clientHeight ? w : { top: el.scrollTop, height: el.clientHeight }))
  }, [])
  useLayoutEffect(() => {
    const el = listRef.current
    if (!el) return
    measure()
    let frame = 0
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(() => ((frame = 0), measure()))
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => {
      el.removeEventListener('scroll', onScroll)
      ro.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [measure])
  const first = Math.max(0, upperBound(tops, win.top - OVERSCAN) - 1)
  const last = Math.min(pages.length, upperBound(tops, win.top + win.height + OVERSCAN))

  // Keep the active thumbnail in view while scrolling the document (without
  // scrollIntoView, which lays out the whole sidebar).
  useEffect(() => {
    const el = listRef.current
    if (!el || currentPage >= pages.length) return
    const top = tops[currentPage] - LIST_PADDING
    const bottom = tops[currentPage + 1]
    if (top < el.scrollTop) el.scrollTop = top
    else if (bottom > el.scrollTop + el.clientHeight) el.scrollTop = bottom - el.clientHeight
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentPage])

  const onThumbClick = (e: React.MouseEvent, page: DisplayPage, index: number) => {
    const r = nextPageSelection(order, selected, picked.anchor, page.ref.id, { toggle: e.ctrlKey || e.metaKey, range: e.shiftKey })
    setPicked({ ids: r.selected, anchor: r.anchor })
    viewActions.goToPage(index)
  }

  const removeSelected = () => {
    if (!selectedList.length) return
    if (selectedList.length >= pages.length) return toast('A document needs at least one page.', 'error')
    if (editorActions.deletePages(selectedList)) {
      toast(`Deleted ${selectedList.length} page${selectedList.length > 1 ? 's' : ''}. Undo with Ctrl+Z.`)
      setPicked({ ids: new Set(), anchor: null })
    }
  }

  const moveSelected = (dir: -1 | 1) => {
    const first = order.indexOf(selectedList[0])
    const rest = order.length - selectedList.length
    const restIndex = dropIndexAmongRest(order, selected, first)
    editorActions.movePages(selectedList, Math.max(0, Math.min(rest, restIndex + dir)))
  }

  const contiguousAt = (edge: 'start' | 'end') => {
    if (!selectedList.length) return true
    const idx = selectedList.map((id) => order.indexOf(id))
    return edge === 'start' ? idx.every((v, i) => v === i) : idx.every((v, i) => v === order.length - selectedList.length + i)
  }

  const onDragStart = (e: React.DragEvent, id: string) => {
    const ids = selected.has(id) ? selected : new Set([id])
    if (!selected.has(id)) setPicked({ ids, anchor: id })
    dragIds.current = ids
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('application/x-page-ids', [...ids].join(','))
  }
  const onDragOverItem = (e: React.DragEvent, index: number) => {
    if (!dragIds.current) return
    e.preventDefault()
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    setDrop(e.clientY < r.top + r.height / 2 ? index : index + 1)
  }
  const onDrop = (e: React.DragEvent) => {
    const ids = dragIds.current
    if (!ids || drop === null) return
    e.preventDefault()
    editorActions.movePages(
      order.filter((id) => ids.has(id)),
      dropIndexAmongRest(order, ids, drop),
    )
    dragIds.current = null
    setDrop(null)
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-11 shrink-0 items-center justify-between border-b border-line pr-2 pl-4">
        <h2 className="text-sm font-semibold">
          Pages <span className="font-normal text-muted" data-testid="pages-count">{pages.length}</span>
        </h2>
        <span className="flex items-center">
          <IconButton label="Insert pages from a PDF (after this page)" onClick={() => pickPdfToInsert(currentPage + 1)} data-testid="insert-pdf">
            <FilePlus2 className="h-4 w-4" />
          </IconButton>
          {onClose && (
            <IconButton label="Close pages panel" onClick={onClose}>
              <X className="h-4 w-4" />
            </IconButton>
          )}
        </span>
      </div>

      {selectedList.length > 0 && (
        <div className="flex shrink-0 flex-wrap items-center gap-0.5 border-b border-line px-2 py-1.5" data-testid="page-actions">
          <span className="mr-auto pl-1 text-xs text-muted">{selectedList.length} selected</span>
          <IconButton label="Rotate left" onClick={() => editorActions.rotatePages(selectedList, -90)} data-testid="page-rotate-left">
            <RotateCcw className="h-4 w-4" />
          </IconButton>
          <IconButton label="Rotate right" onClick={() => editorActions.rotatePages(selectedList, 90)} data-testid="page-rotate-right">
            <RotateCw className="h-4 w-4" />
          </IconButton>
          <IconButton label="Move up" disabled={contiguousAt('start')} onClick={() => moveSelected(-1)} data-testid="page-move-up">
            <ArrowUp className="h-4 w-4" />
          </IconButton>
          <IconButton label="Move down" disabled={contiguousAt('end')} onClick={() => moveSelected(1)} data-testid="page-move-down">
            <ArrowDown className="h-4 w-4" />
          </IconButton>
          <IconButton
            label="Duplicate (with everything placed on it)"
            onClick={() => setPicked({ ids: new Set(editorActions.duplicatePages(selectedList)), anchor: null })}
            data-testid="page-duplicate"
          >
            <Copy className="h-4 w-4" />
          </IconButton>
          <IconButton label="Download only these pages" onClick={() => openExport(selectedList)} data-testid="page-extract">
            <FileOutput className="h-4 w-4" />
          </IconButton>
          <IconButton
            label={selectedList.length >= pages.length ? 'Cannot delete every page' : 'Delete'}
            disabled={selectedList.length >= pages.length}
            onClick={removeSelected}
            className="hover:text-danger"
            data-testid="page-delete"
          >
            <Trash2 className="h-4 w-4" />
          </IconButton>
        </div>
      )}

      <div ref={listRef} className="scroll-thin flex-1 overflow-y-auto">
        <ol
          className="relative"
          style={{ height: tops[pages.length] }}
          aria-label="Page thumbnails"
          aria-multiselectable="true"
          onKeyDown={(e) => {
            if ((e.key === 'Delete' || e.key === 'Backspace') && selectedList.length) {
              e.preventDefault()
              e.stopPropagation()
              removeSelected()
            } else if (e.key === 'Escape') setPicked({ ids: new Set(), anchor: null })
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrop(null)
          }}
          onDrop={onDrop}
          onDragOver={(e) => dragIds.current && e.preventDefault()}
        >
          {pages.slice(first, last).map((page, k) => {
            const i = first + k
            return (
              <Thumbnail
                key={page.ref.id}
                page={page}
                index={i}
                top={tops[i]}
                active={i === currentPage}
                selected={selected.has(page.ref.id)}
                dropBefore={drop === i}
                dropAfter={drop === pages.length && i === pages.length - 1}
                root={listRef}
                onClick={onThumbClick}
                onDragStart={onDragStart}
                onDragOver={onDragOverItem}
                onDragEnd={() => {
                  dragIds.current = null
                  setDrop(null)
                }}
              />
            )
          })}
        </ol>
      </div>
    </div>
  )
}

interface ThumbnailProps {
  page: DisplayPage
  index: number
  /** Offset in the list, px. */
  top: number
  active: boolean
  selected: boolean
  dropBefore: boolean
  dropAfter: boolean
  root: React.RefObject<HTMLDivElement | null>
  onClick: (e: React.MouseEvent, page: DisplayPage, index: number) => void
  onDragStart: (e: React.DragEvent, id: string) => void
  onDragOver: (e: React.DragEvent, index: number) => void
  onDragEnd: () => void
}

const Thumbnail = memo(function Thumbnail({
  page,
  index,
  top,
  active,
  selected,
  dropBefore,
  dropAfter,
  root,
  onClick,
  onDragStart,
  onDragOver,
  onDragEnd,
}: ThumbnailProps) {
  const ref = useRef<HTMLLIElement>(null)
  const cached = getCachedThumbnail(page)
  // Rendered thumbnail per cache key (source page + rotation), so turning a page re-renders it.
  const [rendered, setRendered] = useState<{ key: string; src: string } | null>(null)
  const [failedKey, setFailedKey] = useState<string | null>(null)
  const key = `${renderKey(page.ref)}:${page.ref.rotation}`
  const src = cached ?? (rendered?.key === key ? rendered.src : undefined)
  const failed = failedKey === key
  const height = thumbHeight(page)

  useEffect(() => {
    if (src || failed) return
    const el = ref.current
    if (!el) return
    let job: { cancel: () => void } | null = null
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting && !job) {
          const scheduled = renderThumbnail(page, THUMB_WIDTH)
          job = scheduled
          scheduled.promise.then(
            (url) => setRendered({ key, src: url }),
            (e) => {
              job = null
              if (!(e instanceof RenderCancelled)) setFailedKey(key)
            },
          )
        } else if (!entry.isIntersecting && job) {
          job.cancel()
          job = null
        }
      },
      { root: root.current, rootMargin: '400px 0px' },
    )
    io.observe(el)
    return () => {
      io.disconnect()
      job?.cancel()
    }
  }, [page, key, src, failed, root])

  return (
    <li
      ref={ref}
      data-thumb={index}
      data-thumb-page-id={page.ref.id}
      aria-selected={selected}
      className="absolute inset-x-4 flex flex-col items-center gap-1.5 py-2"
      style={{ top, height: height + ITEM_CHROME }}
      draggable
      onDragStart={(e) => onDragStart(e, page.ref.id)}
      onDragOver={(e) => onDragOver(e, index)}
      onDragEnd={onDragEnd}
    >
      {dropBefore && <span className="absolute top-0 right-0 left-0 h-0.5 rounded bg-accent" data-testid="drop-indicator" />}
      <button
        type="button"
        onClick={(e) => onClick(e, page, index)}
        aria-label={`Go to page ${index + 1}`}
        aria-current={active ? 'page' : undefined}
        className={cn(
          'relative overflow-hidden rounded-md bg-white shadow-page ring-offset-2 ring-offset-surface transition-shadow',
          selected ? 'ring-2 ring-accent' : active ? 'ring-2 ring-accent/40' : 'hover:ring-2 hover:ring-slate-300',
        )}
        style={{ width: THUMB_WIDTH, height }}
      >
        {src ? (
          <img src={src} alt="" width={THUMB_WIDTH} height={height} draggable={false} className="h-full w-full" />
        ) : (
          <span className={cn('block h-full w-full', failed ? 'bg-amber-50' : 'animate-pulse bg-slate-50')} />
        )}
        <ThumbnailEdits page={page} />
      </button>
      <span className={cn('text-xs', active ? 'font-semibold text-accent' : 'text-muted')}>{index + 1}</span>
      {dropAfter && <span className="absolute right-0 bottom-0 left-0 h-0.5 rounded bg-accent" data-testid="drop-indicator" />}
    </li>
  )
})

/** The page's elements drawn over its thumbnail, so the sidebar shows the document as it will be downloaded. */
function ThumbnailEdits({ page }: { page: DisplayPage }) {
  const pageId = page.ref.id
  const elements = useEditorStore(useShallow((s) => s.elements.filter((e) => e.pageId === pageId)))
  const editingId = useEditorStore((s) => s.editingId)
  const fontVersion = useFontStore((s) => s.version)
  if (!elements.length) return null
  const scale = THUMB_WIDTH / page.width
  return (
    <span
      aria-hidden="true"
      data-thumb-edits={elements.length}
      className="pointer-events-none absolute top-0 left-0 origin-center overflow-hidden"
      style={layerTransform(page.baseWidth, page.baseHeight, page.ref.rotation, scale)}
    >
      {/* Redactions first, as on the page: other additions are drawn over them. */}
      {paintOrder(elements).map((el) => (
        <ElementView key={el.id} el={el} scale={scale} editing={el.id === editingId} interactive={false} fontVersion={fontVersion} decorative />
      ))}
    </span>
  )
}

/** Index of the first value in ascending `a` that is greater than `x`. */
function upperBound(a: number[], x: number) {
  let lo = 0
  let hi = a.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (a[mid] <= x) lo = mid + 1
    else hi = mid
  }
  return lo
}
