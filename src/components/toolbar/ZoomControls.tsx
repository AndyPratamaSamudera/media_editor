import { useEffect, useRef, useState } from 'react'
import { ChevronDown, Minus, Plus } from 'lucide-react'
import { IconButton } from '../common/IconButton'
import { useViewStore, viewActions } from '../../stores/viewStore'
import { MAX_ZOOM, MIN_ZOOM, ZOOM_LEVELS } from '../../config'
import { formatPercent } from '../../utils/format'
import { cn } from '../../utils/cn'

const MENU_LEVELS = ZOOM_LEVELS.filter((z) => [0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4].includes(z))

export function ZoomControls() {
  const zoom = useViewStore((s) => s.zoom)
  const fitMode = useViewStore((s) => s.fitMode)
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', close)
    }
  }, [open])

  const choose = (fn: () => void) => {
    fn()
    setOpen(false)
  }

  return (
    <div className="flex items-center gap-0.5" ref={ref}>
      <IconButton label="Zoom out" shortcut="Ctrl −" onClick={viewActions.zoomOut} disabled={zoom <= MIN_ZOOM + 1e-3}>
        <Minus className="h-4 w-4" />
      </IconButton>
      <div className="relative">
        <button
          type="button"
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label={`Zoom ${formatPercent(zoom)}`}
          data-testid="zoom-value"
          onClick={() => setOpen((o) => !o)}
          className="flex h-8 min-w-[4.5rem] items-center justify-center gap-1 rounded-lg px-2 text-sm font-medium tabular-nums hover:bg-slate-100"
        >
          {formatPercent(zoom)}
          <ChevronDown className="h-3.5 w-3.5 text-muted" />
        </button>
        {open && (
          <div role="menu" className="animate-pop absolute top-full left-1/2 z-40 mt-1 w-44 -translate-x-1/2 rounded-xl border border-line bg-surface p-1 shadow-pop">
            <MenuItem active={fitMode === 'width'} onClick={() => choose(() => viewActions.setFitMode('width'))}>Fit width</MenuItem>
            <MenuItem active={fitMode === 'page'} onClick={() => choose(() => viewActions.setFitMode('page'))}>Fit page</MenuItem>
            <div className="my-1 h-px bg-line" />
            {MENU_LEVELS.map((z) => (
              <MenuItem key={z} active={!fitMode && Math.abs(zoom - z) < 1e-3} onClick={() => choose(() => viewActions.setZoom(z))}>
                {formatPercent(z)}
              </MenuItem>
            ))}
          </div>
        )}
      </div>
      <IconButton label="Zoom in" shortcut="Ctrl +" onClick={viewActions.zoomIn} disabled={zoom >= MAX_ZOOM - 1e-3}>
        <Plus className="h-4 w-4" />
      </IconButton>
    </div>
  )
}

function MenuItem({ active, onClick, children }: { active?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={active}
      onClick={onClick}
      className={cn(
        'flex w-full items-center rounded-lg px-3 py-1.5 text-left text-sm hover:bg-slate-100',
        active && 'font-semibold text-accent',
      )}
    >
      {children}
    </button>
  )
}
