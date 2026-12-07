import { releaseCanvas, renderKey, renderRefToCanvas } from './renderPage'
import { Priority, scheduleRender, type ScheduledRender } from './renderScheduler'
import { createTrackedObjectUrl, onRelease } from '../privacy/resourceRegistry'
import type { DisplayPage } from '../../types/pages'

/**
 * Thumbnail cache. Each thumbnail is rendered once, encoded to a small JPEG
 * object URL and its canvas is released, so hundreds of thumbnails cost a few
 * MB instead of hundreds. Keyed by source page and rotation, so reordering
 * pages reuses thumbnails. All URLs are revoked when the document closes.
 */
const cache = new Map<string, string>()
let unregister: (() => void) | null = null

function ensureRegistered() {
  if (unregister) return
  unregister = onRelease(() => {
    cache.clear() // URLs themselves are revoked by the registry.
    unregister = null
  })
}

const key = (page: DisplayPage) => `${renderKey(page.ref)}:${page.ref.rotation}`

export function getCachedThumbnail(page: DisplayPage): string | undefined {
  return cache.get(key(page))
}

export function renderThumbnail(page: DisplayPage, cssWidth: number): ScheduledRender<string> {
  ensureRegistered()
  const k = key(page)
  const scale = cssWidth / page.width
  return scheduleRender(Priority.thumbnail, () => {
    const job = renderRefToCanvas(page.ref, scale, page.ref.rotation)
    return {
      cancel: job.cancel,
      promise: job.promise.then(async (canvas) => {
        try {
          const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.82))
          if (!blob) throw new Error('Thumbnail encoding failed')
          const url = createTrackedObjectUrl(blob)
          cache.set(k, url)
          return url
        } finally {
          releaseCanvas(canvas)
        }
      }),
    }
  })
}
