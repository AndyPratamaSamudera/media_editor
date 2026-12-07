import { memo, useState } from 'react'
import type { DisplayPage } from '../../types/pages'
import type { PageText } from '../../modules/pdf-text/pageText'
import { editExistingText, findReplacement } from '../../modules/pdf-text/replaceText'
import { useEditorStore } from '../../stores/editorStore'

/**
 * With "Edit PDF text", outlines the text blocks of the page; clicking one
 * opens it for editing (see editExistingText).
 */
export const TextBlocksOverlay = memo(function TextBlocksOverlay({ page, text, scale }: { page: DisplayPage; text: PageText; scale: number }) {
  const [hover, setHover] = useState<string | null>(null)
  // Re-render when replacements are added/removed, to mark edited blocks.
  useEditorStore((s) => s.elements.length)
  return (
    <div className="pointer-events-none absolute inset-0" data-testid="text-blocks">
      {text.blocks.map((b) => {
        const edited = !!findReplacement(page.ref.id, b.key)
        const font = text.fonts[b.fontName] ?? text.fonts.ocr
        return (
          <button
            key={b.key}
            type="button"
            data-block-key={b.key}
            data-text-block={b.lines.map((l) => l.text).join(' ')}
            title={`${edited ? 'Edited — click to change again' : 'Click to edit'} · ${font ? `${font.original} → ${font.quality === 'metric' ? 'same-width font' : 'similar font'}` : ''}`}
            onPointerDown={(e) => {
              if (e.button !== 0) return
              e.stopPropagation()
              e.preventDefault()
              void editExistingText(page, text, b)
            }}
            onPointerEnter={() => setHover(b.key)}
            onPointerLeave={() => setHover((h) => (h === b.key ? null : h))}
            className="pointer-events-auto absolute cursor-text rounded-[2px] outline-offset-1"
            style={{
              left: (b.x - 1) * scale,
              top: (b.top - 1) * scale,
              width: (b.width + 2) * scale,
              height: (b.height + 2) * scale,
              outline: hover === b.key ? '2px solid var(--color-accent)' : edited ? '1px dashed rgb(16 185 129 / 0.8)' : '1px dashed rgb(37 99 235 / 0.45)',
              background: hover === b.key ? 'rgb(37 99 235 / 0.06)' : undefined,
            }}
          />
        )
      })}
    </div>
  )
})
