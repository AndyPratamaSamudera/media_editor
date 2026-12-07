import { useState } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import { IconButton } from '../common/IconButton'
import { useViewStore, viewActions } from '../../stores/viewStore'
import { useEditorStore } from '../../stores/editorStore'

export function PageNavigator() {
  const current = useViewStore((s) => s.currentPage)
  const count = useEditorStore((s) => s.pages.length)
  /** Text being typed; null when not editing, so the field follows scrolling. */
  const [draft, setDraft] = useState<string | null>(null)

  const commit = () => {
    const n = Number.parseInt(draft ?? '', 10)
    if (Number.isFinite(n)) viewActions.goToPage(Math.min(count, Math.max(1, n)) - 1)
    setDraft(null)
  }

  return (
    <div className="flex items-center gap-0.5">
      <IconButton label="Previous page" onClick={() => viewActions.goToPage(current - 1)} disabled={current <= 0}>
        <ChevronUp className="h-4 w-4" />
      </IconButton>
      <div className="flex items-center gap-1.5 text-sm">
        <input
          aria-label="Page number"
          data-testid="page-input"
          inputMode="numeric"
          value={draft ?? String(current + 1)}
          onChange={(e) => setDraft(e.target.value.replace(/\D/g, ''))}
          onFocus={(e) => e.target.select()}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              commit()
              e.currentTarget.blur()
            }
          }}
          className="h-8 w-11 rounded-md border border-line bg-surface text-center tabular-nums outline-none focus:border-accent focus:ring-2 focus:ring-accent/20"
        />
        <span className="text-muted tabular-nums" data-testid="page-count">/ {count}</span>
      </div>
      <IconButton label="Next page" onClick={() => viewActions.goToPage(current + 1)} disabled={current >= count - 1}>
        <ChevronDown className="h-4 w-4" />
      </IconButton>
    </div>
  )
}
