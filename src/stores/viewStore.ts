import { create } from 'zustand'
import { MAX_ZOOM, MIN_ZOOM, ZOOM_LEVELS } from '../config'

export type FitMode = 'width' | 'page' | 'auto' | null

export type ToolId =
  | 'select'
  | 'edit-text'
  | 'text'
  | 'image'
  | 'signature'
  | 'stamp'
  | 'draw'
  | 'markup'
  | 'shapes'
  | 'whiteout'
  | 'redact'
  | 'note'
  | 'move-area'

/** Tools that create elements by pressing on the page; existing elements ignore the pointer meanwhile. */
export const CREATION_TOOLS: ReadonlySet<ToolId> = new Set(['edit-text', 'text', 'draw', 'markup', 'shapes', 'whiteout', 'redact', 'note', 'move-area'])

export interface ToolOptions {
  drawMode: 'pen' | 'highlighter'
  penColor: string
  penWidth: number
  highlighterColor: string
  highlighterWidth: number
  markupKind: 'highlight' | 'underline' | 'strikeout'
  markupColors: Record<'highlight' | 'underline' | 'strikeout', string>
  shapeKind: 'rect' | 'ellipse' | 'line' | 'arrow'
  shapeStroke: string
  shapeFill: string | null
  shapeWidth: number
  noteColor: string
  /** Redact a dragged area, or the text dragged across. */
  redactMode: 'area' | 'text'
}

export const DEFAULT_TOOL_OPTIONS: ToolOptions = {
  drawMode: 'pen',
  penColor: '#1d3fbb',
  penWidth: 2,
  highlighterColor: '#ffe14d',
  highlighterWidth: 14,
  markupKind: 'highlight',
  markupColors: { highlight: '#ffe14d', underline: '#1f6feb', strikeout: '#d92d20' },
  shapeKind: 'rect',
  shapeStroke: '#d92d20',
  shapeFill: null,
  shapeWidth: 2,
  noteColor: '#facc15',
  redactMode: 'area',
}

interface ViewState {
  /** 1 = 100 % (true physical size). */
  zoom: number
  /** Fit mode stays active across resizes until the user picks a zoom. */
  fitMode: FitMode
  currentPage: number
  activeTool: ToolId
  toolOptions: ToolOptions
  pagesPanelOpen: boolean
  /** Which list the left sidebar shows. */
  sidebarTab: 'pages' | 'layers'
  propertiesPanelOpen: boolean
  /** Small screens: element properties shown as a sheet over the bottom of the document. */
  propertiesSheetOpen: boolean
  /** A request for the viewport to scroll a page into view. */
  scrollRequest: { pageIndex: number; nonce: number } | null
  /** Unit for positions and sizes in the properties panel. */
  unit: LengthUnit
  /** Space held / dragging: pointer input pans instead of editing. */
  panning: 'off' | 'ready' | 'dragging'
}

export type LengthUnit = 'pt' | 'mm' | 'in'

export const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z))

export const useViewStore = create<ViewState>(() => ({
  zoom: 1,
  fitMode: 'auto',
  currentPage: 0,
  activeTool: 'select',
  toolOptions: DEFAULT_TOOL_OPTIONS,
  pagesPanelOpen: true,
  sidebarTab: 'pages',
  propertiesPanelOpen: true,
  propertiesSheetOpen: false,
  scrollRequest: null,
  unit: 'mm',
  panning: 'off',
}))

export const viewActions = {
  setZoom(zoom: number) {
    useViewStore.setState({ zoom: clampZoom(zoom), fitMode: null })
  },
  zoomIn() {
    const { zoom } = useViewStore.getState()
    const next = ZOOM_LEVELS.find((z) => z > zoom + 1e-3) ?? MAX_ZOOM
    viewActions.setZoom(next)
  },
  zoomOut() {
    const { zoom } = useViewStore.getState()
    const next = [...ZOOM_LEVELS].reverse().find((z) => z < zoom - 1e-3) ?? MIN_ZOOM
    viewActions.setZoom(next)
  },
  setFitMode(fitMode: FitMode) {
    useViewStore.setState({ fitMode })
  },
  goToPage(pageIndex: number) {
    useViewStore.setState({ scrollRequest: { pageIndex, nonce: Math.random() } })
  },
  setCurrentPage(currentPage: number) {
    if (useViewStore.getState().currentPage !== currentPage) useViewStore.setState({ currentPage })
  },
  setTool(activeTool: ToolId) {
    if (useViewStore.getState().activeTool !== activeTool) useViewStore.setState({ activeTool })
  },
  setToolOptions(patch: Partial<ToolOptions>) {
    useViewStore.setState((s) => ({ toolOptions: { ...s.toolOptions, ...patch } }))
  },
  reset() {
    useViewStore.setState({ zoom: 1, fitMode: 'auto', currentPage: 0, activeTool: 'select', scrollRequest: null, propertiesSheetOpen: false })
  },
}
