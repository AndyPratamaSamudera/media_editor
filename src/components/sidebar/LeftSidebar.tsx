import { useViewStore } from '../../stores/viewStore'
import { PagesPanel } from './PagesPanel'
import { LayersPanel } from './LayersPanel'
import { cn } from '../../utils/cn'

/** Left sidebar: page thumbnails, or the layers of the current page. */
export function LeftSidebar({ onClose }: { onClose?: () => void }) {
  const tab = useViewStore((s) => s.sidebarTab)
  return (
    <div className="flex h-full flex-col">
      <div role="tablist" aria-label="Sidebar" className="flex shrink-0 gap-1 border-b border-line p-1.5">
        {(['pages', 'layers'] as const).map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            data-testid={`sidebar-${t}`}
            onClick={() => useViewStore.setState({ sidebarTab: t })}
            className={cn(
              'flex-1 rounded-md px-2 py-1 text-xs font-medium',
              tab === t ? 'bg-slate-100 text-ink' : 'text-muted hover:bg-slate-50 hover:text-ink',
            )}
          >
            {t === 'pages' ? 'Pages' : 'Layers'}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1">{tab === 'pages' ? <PagesPanel onClose={onClose} /> : <LayersPanel onClose={onClose} />}</div>
    </div>
  )
}
