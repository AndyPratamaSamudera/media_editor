import { Fragment, memo } from 'react'
import type { TextElement } from '../../../types/elements'
import { textLayoutOf } from '../../../modules/text-editor/measure'
import { cssFont, faceMetrics } from '../../../modules/fonts/fontCatalog'

/**
 * Draws a text element from its computed layout: one absolutely placed run
 * per line, underline drawn from font metrics. Nothing is left to the
 * browser's own line breaking, so the export can reproduce it exactly.
 */
export const TextContent = memo(function TextContent({ el, scale }: { el: TextElement; scale: number; fontVersion: number }) {
  const layout = textLayoutOf(el)
  const m = faceMetrics(el.fontFamily, el.bold, el.italic)
  const font = cssFont(el.fontFamily, el.bold, el.italic, el.fontSize * scale)
  const lineBox = layout.lineBoxHeight * scale
  return (
    <>
      {layout.lines.map((line, i) => (
        <Fragment key={i}>
          <div
            className="absolute whitespace-pre"
            style={{
              left: line.x * scale,
              top: i * lineBox,
              height: lineBox,
              // `font` first: the shorthand resets line-height to `normal`,
              // which would drop the half-leading and lift the text ~5 %.
              font,
              lineHeight: `${lineBox}px`,
              color: el.color,
              fontKerning: 'none',
              fontVariantLigatures: 'none',
            }}
          >
            {line.text}
          </div>
          {el.underline && line.width > 0 && (
            <div
              className="absolute"
              style={{
                left: line.x * scale,
                top: (line.baseline - m.underlinePosition * el.fontSize) * scale,
                width: line.width * scale,
                height: Math.max(0.5, m.underlineThickness * el.fontSize * scale),
                background: el.color,
              }}
            />
          )}
        </Fragment>
      ))}
    </>
  )
})
