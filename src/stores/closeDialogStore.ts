import { create } from 'zustand'
import { closeDocument } from '../modules/upload/documentSession'
import { hasUnsavedChanges, useEditorStore } from './editorStore'
import { useExportStore } from './exportStore'

/** Edits that exist only in this tab: there are changes, and they were not downloaded as they are now. */
export function hasUnsavedWork(): boolean {
  const s = useEditorStore.getState()
  const d = useExportStore.getState().downloaded
  if (d && d.elements === s.elements && d.pages === s.pages) return false
  return hasUnsavedChanges(s)
}

export const useCloseDialog = create<{ open: boolean }>(() => ({ open: false }))

/** Closes right away, or asks first when there are edits that would be lost. */
export function requestClose() {
  if (hasUnsavedWork()) useCloseDialog.setState({ open: true })
  else closeDocument()
}
