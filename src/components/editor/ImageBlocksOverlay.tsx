import { memo, useEffect, useState } from 'react'
import type { DisplayPage } from '../../types/pages'
import { loadPageImages, pageImagesKey, usePageImagesStore } from '../../modules/pdf-content/pageImages'
import { liftPageImage } from '../../modules/pdf-editor/liftImage'

/**
 * With "Edit PDF text & images", outlines the images drawn by the page itself;
 * clicking one takes it out of the page as a movable image (see liftPageImage).
 */
export const ImageBlocksOverlay = memo(function ImageBlocksOverlay({ page, index, scale }: { page: DisplayPage; index: number; scale: number }) {
  const key = pageImagesKey(page.ref.docId, page.ref.sourceIndex)
  const entry = usePageImagesStore((s) => s.entries[key])
  const [hover, setHover] = useState<number | null>(null)
  useEffect(() => {
    void loadPageImages(page.ref.docId, page.ref.sourceIndex)
  }, [page.ref.docId, page.ref.sourceIndex])
  if (entry?.status !== 'ready') return null
  const lifted = new Set(page.ref.lifted ?? [])
  return (
    <div className="pointer-events-none absolute inset-0" data-testid="image-blocks" data-image-count={entry.images.length}>
      {entry.images
        .filter((img) => !lifted.has(img.drawIndex))
        .map((img) => (
          <button
            key={img.drawIndex}
            type="button"
            data-image-draw={img.drawIndex}
            aria-label="Image from the PDF — click to move it"
            title="Image from the PDF — click to move, resize or delete it"
            onPointerDown={(e) => {
              if (e.button !== 0) return
              e.stopPropagation()
              e.preventDefault()
              void liftPageImage(page, img, index + 1)
            }}
            onPointerEnter={() => setHover(img.drawIndex)}
            onPointerLeave={() => setHover((h) => (h === img.drawIndex ? null : h))}
            className="pointer-events-auto absolute cursor-pointer rounded-[2px]"
            style={{
              left: img.box.x * scale,
              top: img.box.y * scale,
              width: img.box.width * scale,
              height: img.box.height * scale,
              transform: img.box.rotation ? `rotate(${img.box.rotation}deg)` : undefined,
              outline: hover === img.drawIndex ? '2px solid rgb(217 119 6)' : '1px dashed rgb(217 119 6 / 0.7)',
              outlineOffset: 1,
              background: hover === img.drawIndex ? 'rgb(217 119 6 / 0.08)' : undefined,
            }}
          />
        ))}
    </div>
  )
})
