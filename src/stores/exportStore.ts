import { create } from 'zustand'
import type { ExportReport } from '../modules/export/buildPdf'
import type { EditorElement } from '../types/elements'
import type { PageRef } from '../types/pages'

export type ExportPhase = 'options' | 'working' | 'preview' | 'error'

export interface ExportOutput {
  bytes: Uint8Array
  report: ExportReport
  fileName: string
}

interface ExportState {
  open: boolean
  /** Pages preselected by "Extract selected pages"; null = whole document. */
  initialPageIds: string[] | null
  phase: ExportPhase
  stage: string
  output: ExportOutput | null
  error: string | null
  /** Editor state at the last download (by identity): unchanged since then = nothing to lose. */
  downloaded: { elements: EditorElement[]; pages: PageRef[]; at: number; fileName: string } | null
}

const initial = { open: false, initialPageIds: null, phase: 'options' as const, stage: '', output: null, error: null }

export const useExportStore = create<ExportState>(() => ({ ...initial, downloaded: null }))

export function openExport(pageIds: string[] | null = null) {
  useExportStore.setState({ ...initial, open: true, initialPageIds: pageIds })
}

/** Closing drops the generated file from memory. */
export function closeExport() {
  useExportStore.setState(initial)
}

export function resetExport() {
  useExportStore.setState({ ...initial, downloaded: null })
}
