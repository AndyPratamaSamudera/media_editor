import { Download, Lock, PanelRight, X } from 'lucide-react'
import { MobileInsertMenu } from './MobileInsertMenu'
import { HistoryButtons, SaveStatus } from './HistoryButtons'
import { IconButton } from '../common/IconButton'
import { Button } from '../common/Button'
import { Tooltip } from '../common/Tooltip'
import { LogoMark } from '../common/Logo'
import { ZoomControls } from './ZoomControls'
import { PageNavigator } from './PageNavigator'
import { useDocumentStore } from '../../stores/documentStore'
import { useViewStore } from '../../stores/viewStore'
import { requestClose } from '../../stores/closeDialogStore'
import { openExport } from '../../stores/exportStore'

export function TopToolbar() {
  const fileName = useDocumentStore((s) => s.meta?.fileName ?? '')
  const propertiesOpen = useViewStore((s) => s.propertiesPanelOpen)

  return (
    <header className="flex h-14 shrink-0 items-center gap-2 border-b border-line bg-surface px-2 sm:px-3">
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        <LogoMark className="h-7 w-7 shrink-0" />
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold" title={fileName} data-testid="file-name">
            {fileName}
          </p>
          <p className="hidden items-center gap-1 text-[11px] text-muted sm:flex">
            <Lock className="h-3 w-3" /> <SaveStatus />
          </p>
        </div>
      </div>

      <div className="hidden items-center gap-1 md:flex">
        <HistoryButtons />
        <div className="mx-1.5 h-5 w-px bg-line" />
        <ZoomControls />
        <div className="mx-1.5 h-5 w-px bg-line" />
        <PageNavigator />
      </div>

      <div className="flex flex-1 items-center justify-end gap-1.5">
        <IconButton
          label={propertiesOpen ? 'Hide properties' : 'Show properties'}
          active={propertiesOpen}
          className="hidden lg:inline-flex"
          onClick={() => useViewStore.setState({ propertiesPanelOpen: !propertiesOpen })}
        >
          <PanelRight className="h-4 w-4" />
        </IconButton>
        <Tooltip label="Download the edited PDF (Ctrl+S) — free, no watermark">
          <Button variant="primary" size="sm" onClick={() => openExport()} aria-label="Download PDF" data-testid="download">
            <Download className="h-4 w-4" />
            <span className="hidden sm:inline">Download</span>
          </Button>
        </Tooltip>
        <IconButton label="Close document" onClick={requestClose} data-testid="close-document">
          <X className="h-4 w-4" />
        </IconButton>
      </div>
    </header>
  )
}

/** Compact controls for small screens, docked at the bottom. */
export function MobileBottomBar({ onOpenPages }: { onOpenPages: () => void }) {
  const tool = useViewStore((s) => s.activeTool)
  return (
    <div className="flex h-12 shrink-0 items-center justify-between gap-1 border-t border-line bg-surface px-1 md:hidden">
      <button type="button" onClick={onOpenPages} className="rounded-lg px-2 py-1.5 text-sm font-medium hover:bg-slate-100">
        Pages
      </button>
      <MobileInsertMenu />
      {tool === 'text' && <span className="text-xs text-accent">Tap a page</span>}
      <HistoryButtons />
      <PageNavigator />
    </div>
  )
}
