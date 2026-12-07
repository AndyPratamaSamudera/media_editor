import { useEffect, useState } from 'react'
import { TopToolbar, MobileBottomBar } from '../toolbar/TopToolbar'
import { ToolRail } from '../sidebar/ToolRail'
import { LeftSidebar } from '../sidebar/LeftSidebar'
import { PropertiesPanel, PropertiesSheet } from '../properties/PropertiesPanel'
import { DocumentViewport } from './DocumentViewport'
import { ToolOptionsBar } from '../toolbar/ToolOptionsBar'
import { useViewStore } from '../../stores/viewStore'
import { useEditorShortcuts } from '../../hooks/useEditorShortcuts'
import { APP_NAME } from '../../config'
import { useDocumentStore } from '../../stores/documentStore'
import { ExportDialog } from '../dialogs/ExportDialog'

export function EditorLayout() {
  const pagesOpen = useViewStore((s) => s.pagesPanelOpen)
  const propertiesOpen = useViewStore((s) => s.propertiesPanelOpen)
  const fileName = useDocumentStore((s) => s.meta?.fileName)
  const [mobilePages, setMobilePages] = useState(false)
  useEditorShortcuts()

  useEffect(() => {
    document.title = fileName ? `${fileName} — ${APP_NAME}` : APP_NAME
    return () => {
      document.title = `${APP_NAME} — Free PDF editor`
    }
  }, [fileName])

  return (
    <div className="flex h-full flex-col bg-bg" data-testid="editor">
      <TopToolbar />
      <div className="relative flex min-h-0 flex-1">
        <div className="hidden md:flex">
          <ToolRail />
          {pagesOpen && (
            <aside aria-label="Pages and layers" className="w-56 border-r border-line bg-surface">
              <LeftSidebar />
            </aside>
          )}
        </div>
        <main className="relative min-w-0 flex-1">
          <ToolOptionsBar />
          <DocumentViewport />
          <PropertiesSheet />
        </main>
        {propertiesOpen && (
          <div className="hidden lg:block">
            <PropertiesPanel />
          </div>
        )}
        {mobilePages && (
          <div className="absolute inset-0 z-30 flex md:hidden">
            <aside aria-label="Pages" className="animate-pop w-56 border-r border-line bg-surface shadow-pop">
              <LeftSidebar onClose={() => setMobilePages(false)} />
            </aside>
            <button type="button" aria-label="Close pages" className="flex-1 bg-slate-900/30" onClick={() => setMobilePages(false)} />
          </div>
        )}
      </div>
      <MobileBottomBar onOpenPages={() => setMobilePages(true)} />
      <ExportDialog />
    </div>
  )
}
