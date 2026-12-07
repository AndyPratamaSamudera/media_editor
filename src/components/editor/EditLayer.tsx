import { memo, useCallback, useEffect, useRef } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { ElementView } from './elements/ElementView'
import { SelectionFrame } from './elements/SelectionFrame'
import { TextEditor } from './elements/TextEditor'
import { useEditorStore, editorActions } from '../../stores/editorStore'
import { CREATION_TOOLS, useViewStore } from '../../stores/viewStore'
import { startCreation } from './creation'
import { TextBlocksOverlay } from './TextBlocksOverlay'
import { ImageBlocksOverlay } from './ImageBlocksOverlay'
import { loadPageText, pageTextKey, usePageTextStore } from '../../modules/pdf-text/pageText'
import { useFontStore } from '../../modules/fonts/fontLoader'
import { baseToDisplay, clientToBase } from '../../modules/pdf-renderer/pageRotation'
import { frameOf, fromDisplayPlacement } from '../../modules/pdf-editor/displayGeometry'
import { clampCenterToPage } from '../../modules/pdf-editor/geometry'
import { elementBox, moveElementPatch } from '../../modules/pdf-editor/elementBox'
import { trackPointer } from '../../modules/pdf-editor/trackPointer'
import { createTextElement } from '../../modules/pdf-editor/elementFactory'
import { insertImages } from '../../modules/pdf-editor/editorTools'
import { paintOrder } from '../../modules/pdf-editor/layers'
import type { EditorElement } from '../../types/elements'
import type { DisplayPage } from '../../types/pages'

interface EditLayerProps {
  page: DisplayPage
  index: number
  scale: number
}

const TOOL_CURSOR: Partial<Record<string, string>> = {
  text: 'text',
  draw: 'crosshair',
  shapes: 'crosshair',
  whiteout: 'crosshair',
  redact: 'crosshair',
  note: 'copy',
  markup: 'text',
}

/** Pixels the pointer must travel before a press on an element becomes a drag. */
const DRAG_THRESHOLD_PX = 3

/**
 * Interactive layer over one page. It works purely in the page space of the
 * source page: pointer positions go through clientToBase(), elements are drawn
 * at page space × scale, and a page the user turned turns this whole layer.
 */
export const EditLayer = memo(function EditLayer({ page, index, scale }: EditLayerProps) {
  const ref = useRef<HTMLDivElement>(null)
  const pageId = page.ref.id
  const pageWidth = page.baseWidth
  const pageHeight = page.baseHeight
  const rotation = page.ref.rotation
  const elements = useEditorStore(useShallow((s) => s.elements.filter((e) => e.pageId === pageId)))
  const selectedId = useEditorStore((s) => s.selectedId)
  const editingId = useEditorStore((s) => s.editingId)
  const tool = useViewStore((s) => s.activeTool)
  const panning = useViewStore((s) => s.panning)
  const fontVersion = useFontStore((s) => s.version)
  const interactive = panning === 'off'
  // With a drawing/marking tool, presses go to the page, not to existing elements.
  const creating = CREATION_TOOLS.has(tool) && tool !== 'text'
  const redactMode = useViewStore((s) => s.toolOptions.redactMode)
  const needsText = tool === 'edit-text' || tool === 'markup' || (tool === 'redact' && redactMode === 'text')
  const textKey = pageTextKey(page.ref.docId, page.ref.sourceIndex)
  const textEntry = usePageTextStore((s) => (needsText ? s.entries[textKey] : undefined))
  const pageText = textEntry?.status === 'ready' ? textEntry.text : null

  useEffect(() => {
    if (needsText) void loadPageText(page.ref.docId, page.ref.sourceIndex)
  }, [needsText, page.ref.docId, page.ref.sourceIndex])

  const toPage = useCallback(
    (clientX: number, clientY: number) =>
      clientToBase(clientX, clientY, ref.current!.closest('[data-page-id]')!.getBoundingClientRect(), scale, pageWidth, pageHeight, rotation),
    [scale, pageWidth, pageHeight, rotation],
  )

  const onLayerPointerDown = (e: React.PointerEvent) => {
    if (!interactive || e.button !== 0 || e.target !== ref.current) return
    if (tool === 'text') {
      e.preventDefault() // keep focus for the new text box
      editorActions.stopEditing()
      // Upright as seen, also on a page the user turned.
      const at = baseToDisplay(toPage(e.clientX, e.clientY), pageWidth, pageHeight, rotation)
      const el = fromDisplayPlacement(createTextElement(pageId, at), frameOf(page))
      editorActions.beginGesture()
      editorActions.addTransient(el)
      editorActions.startEditing(el.id)
      useViewStore.setState({ activeTool: 'select' })
      return
    }
    if (creating) {
      if (startCreation(e, tool, { page, scale, toPage, text: pageText })) e.preventDefault()
      return
    }
    editorActions.stopEditing()
    editorActions.select(null)
  }

  const onElementPointerDown = useCallback(
    (e: React.PointerEvent, el: EditorElement) => {
      if (useViewStore.getState().panning !== 'off' || e.button !== 0) return
      e.stopPropagation()
      e.preventDefault()
      if (useEditorStore.getState().editingId === el.id) return
      editorActions.stopEditing()
      editorActions.select(el.id)
      // Re-read: stopEditing may have changed it (e.g. removed an empty box).
      const startEl = editorActions.getElement(el.id)
      if (!startEl) return
      const start = toPage(e.clientX, e.clientY)
      let moved = false
      editorActions.beginGesture()
      trackPointer(
        e,
        (ev) => {
          const p = toPage(ev.clientX, ev.clientY)
          let dx = p.x - start.x
          let dy = p.y - start.y
          if (!moved && Math.hypot(dx, dy) * scale < DRAG_THRESHOLD_PX) return
          moved = true
          if (ev.shiftKey) {
            if (Math.abs(dx) > Math.abs(dy)) dy = 0
            else dx = 0
          }
          const box = clampCenterToPage({ ...elementBox(startEl), x: startEl.x + dx, y: startEl.y + dy }, pageWidth, pageHeight)
          editorActions.updateTransient(startEl.id, moveElementPatch(startEl, box.x - startEl.x, box.y - startEl.y))
        },
        (cancelled) => (moved && !cancelled ? editorActions.endGesture('Move') : editorActions.cancelGesture()),
      )
    },
    [toPage, scale, pageWidth, pageHeight],
  )

  const onDoubleClick = useCallback((el: EditorElement) => {
    if (el.type === 'text') editorActions.startEditing(el.id)
  }, [])

  const selected = elements.find((e) => e.id === selectedId)
  const editing = elements.find((e) => e.id === editingId)

  return (
    <div
      ref={ref}
      data-edit-layer={index}
      data-text-state={needsText ? (textEntry?.status ?? 'loading') : undefined}
      className="absolute inset-0"
      style={{ cursor: interactive ? TOOL_CURSOR[tool] : undefined, touchAction: creating ? 'none' : undefined }}
      onPointerDown={onLayerPointerDown}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault()
          e.dataTransfer.dropEffect = 'copy'
        }
      }}
      onDrop={(e) => {
        const files = Array.from(e.dataTransfer.files).filter((f) => f.type.startsWith('image/') || /\.(png|jpe?g|webp)$/i.test(f.name))
        if (!files.length) return
        e.preventDefault()
        void insertImages(files, pageId, toPage(e.clientX, e.clientY))
      }}
    >
      {/* Elements are clipped to the page, like in the exported PDF; handles are not. */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {/* Redactions remove the original page content under your additions, so they are drawn beneath them. */}
        {paintOrder(elements).map((el) => (
          <ElementView
            key={el.id}
            el={el}
            scale={scale}
            editing={el.id === editingId}
            interactive={interactive && !creating}
            fontVersion={fontVersion}
            onPointerDown={onElementPointerDown}
            onDoubleClick={onDoubleClick}
          />
        ))}
      </div>
      {tool === 'edit-text' && interactive && <ImageBlocksOverlay page={page} index={index} scale={scale} />}
      {tool === 'edit-text' && interactive && pageText && <TextBlocksOverlay page={page} text={pageText} scale={scale} />}
      {selected && (
        <SelectionFrame
          el={selected}
          scale={scale}
          editing={selected.id === editingId}
          pageWidth={pageWidth}
          pageHeight={pageHeight}
          pageRotation={rotation}
          toPage={toPage}
        />
      )}
      {editing?.type === 'text' && <TextEditor el={editing} scale={scale} fontVersion={fontVersion} />}
    </div>
  )
})

