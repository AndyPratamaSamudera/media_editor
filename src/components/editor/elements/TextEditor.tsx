import { useEffect, useRef } from 'react'
import type { TextElement } from '../../../types/elements'
import { textLayoutOf } from '../../../modules/text-editor/measure'
import { cssFont } from '../../../modules/fonts/fontCatalog'
import { editorActions } from '../../../stores/editorStore'

/**
 * Native textarea laid exactly over the text element (same font, size,
 * line height, rotation), so the caret, selection, IME and spellcheck behave
 * like any text field. Typing updates the element live; leaving commits.
 */
export function TextEditor({ el, scale }: { el: TextElement; scale: number; fontVersion: number }) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const layout = textLayoutOf(el)
  const lineBox = layout.lineBoxHeight * scale

  useEffect(() => {
    const ta = ref.current
    if (!ta) return
    const focus = () => {
      if (document.activeElement === ta) return
      ta.focus({ preventScroll: true })
      ta.setSelectionRange(ta.value.length, ta.value.length)
    }
    // At once, so the first keystrokes are not lost (the press that opened the
    // editor does not move focus), and again after that interaction has
    // finished, in case the browser moved focus anyway.
    focus()
    const id = requestAnimationFrame(focus)
    return () => cancelAnimationFrame(id)
  }, [])

  const caretRoom = el.autoWidth ? Math.max(2, el.fontSize * scale * 0.6) : 0
  return (
    <textarea
      ref={ref}
      data-testid="text-editor"
      aria-label="Text"
      value={el.text}
      spellCheck
      onChange={(e) => editorActions.updateTransient<TextElement>(el.id, { text: e.target.value })}
      onBlur={() => editorActions.stopEditing()}
      onKeyDown={(e) => {
        if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) {
          e.preventDefault()
          e.currentTarget.blur()
        }
        if (e.key === 'Tab') e.preventDefault() // tabs cannot be laid out consistently
      }}
      onPointerDown={(e) => e.stopPropagation()}
      className="absolute m-0 resize-none overflow-hidden border-0 p-0 outline-none"
      style={{
        left: el.x * scale,
        top: el.y * scale,
        width: layout.width * scale + caretRoom,
        height: layout.height * scale,
        transform: el.rotation ? `rotate(${el.rotation}deg)` : undefined,
        transformOrigin: `${(layout.width * scale) / 2}px ${(layout.height * scale) / 2}px`,
        font: cssFont(el.fontFamily, el.bold, el.italic, el.fontSize * scale),
        lineHeight: `${lineBox}px`,
        color: el.color,
        background: el.backgroundColor ?? 'transparent',
        textAlign: el.align,
        whiteSpace: el.autoWidth ? 'pre' : 'pre-wrap',
        overflowWrap: el.autoWidth ? 'normal' : 'anywhere',
        fontKerning: 'none',
        fontVariantLigatures: 'none',
        textDecoration: el.underline ? 'underline' : 'none',
        caretColor: 'var(--color-accent)',
      }}
    />
  )
}
