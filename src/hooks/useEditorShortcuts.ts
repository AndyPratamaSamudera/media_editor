import { openExport, useExportStore } from '../stores/exportStore'
import { useEffect } from 'react'
import { useViewStore, viewActions } from '../stores/viewStore'
import { editorActions, useEditorStore } from '../stores/editorStore'
import { currentPageId, insertImages, pickImages } from '../modules/pdf-editor/editorTools'
import { getDisplayPage } from '../stores/pages'
import { displayVectorToBase } from '../modules/pdf-renderer/pageRotation'
import { clampCenterToPage } from '../modules/pdf-editor/geometry'
import { elementBox, moveElementPatch } from '../modules/pdf-editor/elementBox'

/** True when the user is typing; shortcuts must not hijack text input. */
export function isTypingTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
  )
}

export function useEditorShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey
      const key = e.key.toLowerCase()

      // Zoom shortcuts also apply while typing — browsers would otherwise zoom the whole UI.
      if (mod && (e.key === '+' || e.key === '=')) return void (e.preventDefault(), viewActions.zoomIn())
      if (mod && (e.key === '-' || e.key === '_')) return void (e.preventDefault(), viewActions.zoomOut())
      if (mod && e.key === '0') return void (e.preventDefault(), viewActions.setZoom(1))
      if (mod && key === 's') {
        e.preventDefault()
        if (!useExportStore.getState().open) openExport()
        return
      }

      if (isTypingTarget(e.target)) return

      if (mod && key === 'z') return void (e.preventDefault(), e.shiftKey ? editorActions.redo() : editorActions.undo())
      if (mod && key === 'y') return void (e.preventDefault(), editorActions.redo())

      const { selectedId } = useEditorStore.getState()
      const selected = editorActions.getElement(selectedId)

      if (mod && key === 'd') {
        e.preventDefault() // also stops the browser's bookmark dialog
        if (selected) editorActions.duplicate(selected.id)
        return
      }
      if (mod || e.altKey) return

      if (selected) {
        switch (e.key) {
          case 'Delete':
          case 'Backspace':
            e.preventDefault()
            editorActions.remove(selected.id)
            return
          case 'Escape':
            editorActions.select(null)
            return
          case 'Enter':
            if (selected.type === 'text') {
              e.preventDefault()
              editorActions.startEditing(selected.id)
            }
            return
          case 'ArrowUp':
          case 'ArrowDown':
          case 'ArrowLeft':
          case 'ArrowRight': {
            e.preventDefault()
            const step = e.shiftKey ? 10 : 1
            const page = getDisplayPage(selected.pageId)
            if (!page || selected.type === 'markup') return
            // Arrows move the element the way the user sees the page, even when the page is turned.
            const v = displayVectorToBase(
              { x: e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0, y: e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0 },
              page.ref.rotation,
            )
            const box = clampCenterToPage({ ...elementBox(selected), x: selected.x + v.x, y: selected.y + v.y }, page.baseWidth, page.baseHeight)
            editorActions.update(selected.id, moveElementPatch(selected, box.x - selected.x, box.y - selected.y), 'Move', 'nudge')
            return
          }
        }
      }

      const { currentPage } = useViewStore.getState()
      const count = useEditorStore.getState().pages.length
      switch (e.key) {
        case 'v':
        case 'V':
          useViewStore.setState({ activeTool: 'select' })
          break
        case 't':
        case 'T':
          useViewStore.setState({ activeTool: 'text' })
          break
        case 'e':
        case 'E':
          useViewStore.setState({ activeTool: 'edit-text' })
          break
        case 'd':
        case 'D':
          useViewStore.setState({ activeTool: 'draw' })
          break
        case 'h':
        case 'H':
          useViewStore.setState({ activeTool: 'markup' })
          break
        case 's':
        case 'S':
          useViewStore.setState({ activeTool: 'shapes' })
          break
        case 'w':
        case 'W':
          useViewStore.setState({ activeTool: 'whiteout' })
          break
        case 'r':
        case 'R':
          useViewStore.setState({ activeTool: 'redact' })
          break
        case 'm':
        case 'M':
          useViewStore.setState({ activeTool: 'move-area' })
          break
        case 'i':
        case 'I':
          pickImages()
          break
        case 'Escape':
          useViewStore.setState({ activeTool: 'select' })
          break
        case 'ArrowRight':
        case 'n':
          if (e.key === 'ArrowRight' && hasHorizontalOverflow()) return
          e.preventDefault()
          viewActions.goToPage(Math.min(count - 1, currentPage + 1))
          break
        case 'ArrowLeft':
        case 'p':
          if (e.key === 'ArrowLeft' && hasHorizontalOverflow()) return
          e.preventDefault()
          viewActions.goToPage(Math.max(0, currentPage - 1))
          break
      }
    }

    // Paste an image from the clipboard onto the current page.
    const onPaste = (e: ClipboardEvent) => {
      if (isTypingTarget(e.target)) return
      const files = Array.from(e.clipboardData?.files ?? []).filter((f) => f.type.startsWith('image/'))
      if (!files.length) return
      e.preventDefault()
      void insertImages(files, currentPageId())
    }

    window.addEventListener('keydown', onKey)
    window.addEventListener('paste', onPaste)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('paste', onPaste)
    }
  }, [])
}

function hasHorizontalOverflow() {
  const el = document.querySelector<HTMLElement>('[data-testid="document-viewport"]')
  return !!el && el.scrollWidth > el.clientWidth + 1
}
