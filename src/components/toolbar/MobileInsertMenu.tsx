import { useEffect, useRef, useState } from 'react'
import { BoxSelect, Eraser, EyeOff, Highlighter, ImagePlus, PenLine, Pencil, Plus, Shapes, Stamp, StickyNote, TextCursorInput, Type } from 'lucide-react'
import { useViewStore, type ToolId } from '../../stores/viewStore'
import { pickImages } from '../../modules/pdf-editor/editorTools'
import { openMarkDialog } from '../../stores/markDialogStore'

/** Small-screen access to the insert tools (the tool rail is hidden there). */
export function MobileInsertMenu() {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [open])

  const tool = (activeTool: ToolId) => () => useViewStore.setState({ activeTool })
  const items = [
    { label: 'Edit PDF text & images', icon: TextCursorInput, run: tool('edit-text') },
    { label: 'Text', icon: Type, run: tool('text') },
    { label: 'Image', icon: ImagePlus, run: pickImages },
    { label: 'Signature', icon: PenLine, run: () => openMarkDialog('signature') },
    { label: 'Stamp', icon: Stamp, run: () => openMarkDialog('stamp') },
    { label: 'Draw', icon: Pencil, run: tool('draw') },
    { label: 'Mark text', icon: Highlighter, run: tool('markup') },
    { label: 'Shapes', icon: Shapes, run: tool('shapes') },
    { label: 'Move area', icon: BoxSelect, run: tool('move-area') },
    { label: 'Whiteout', icon: Eraser, run: tool('whiteout') },
    { label: 'Redact', icon: EyeOff, run: tool('redact') },
    { label: 'Note', icon: StickyNote, run: tool('note') },
  ]
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        data-testid="mobile-add"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-1 rounded-lg bg-accent px-3 py-1.5 text-sm font-medium text-white"
      >
        <Plus className="h-4 w-4" /> Add
      </button>
      {open && (
        <div role="menu" className="animate-pop scroll-thin absolute bottom-full left-0 mb-2 max-h-[70vh] w-48 overflow-y-auto rounded-xl border border-line bg-surface p-1 shadow-pop">
          {items.map(({ label, icon: Icon, run }) => (
            <button
              key={label}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false)
                run()
              }}
              className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm hover:bg-slate-100"
            >
              <Icon className="h-4 w-4 text-slate-600" /> {label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
