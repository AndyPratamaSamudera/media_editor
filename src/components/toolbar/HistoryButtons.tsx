import { Redo2, Undo2 } from 'lucide-react'
import { IconButton } from '../common/IconButton'
import { editorActions, useEditorStore } from '../../stores/editorStore'
import { useExportStore } from '../../stores/exportStore'

export function HistoryButtons() {
  const undoLabel = useEditorStore((s) => s.history.past.at(-1)?.label)
  const redoLabel = useEditorStore((s) => s.history.future.at(-1)?.label)
  return (
    <>
      <IconButton label={undoLabel ? `Undo ${undoLabel.toLowerCase()}` : 'Nothing to undo'} shortcut="Ctrl Z" disabled={!undoLabel} onClick={editorActions.undo} data-testid="undo">
        <Undo2 className="h-4 w-4" />
      </IconButton>
      <IconButton label={redoLabel ? `Redo ${redoLabel.toLowerCase()}` : 'Nothing to redo'} shortcut="Ctrl ⇧ Z" disabled={!redoLabel} onClick={editorActions.redo} data-testid="redo">
        <Redo2 className="h-4 w-4" />
      </IconButton>
    </>
  )
}

export function SaveStatus() {
  const changed = useEditorStore((s) => s.history.past.length > 0)
  const downloadedNow = useEditorStore((s) => {
    const d = useExportStore.getState().downloaded
    return Boolean(d && d.elements === s.elements && d.pages === s.pages)
  })
  const downloaded = useExportStore((s) => s.downloaded)
  if (downloaded && downloadedNow) {
    const time = new Date(downloaded.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    return <span data-testid="save-status">Downloaded at {time}</span>
  }
  return (
    <span data-testid="save-status">
      {changed ? (downloaded ? 'Changed since your download · kept in this tab only' : 'Unsaved changes · kept in this tab only') : 'Opened on this device · no changes yet'}
    </span>
  )
}
