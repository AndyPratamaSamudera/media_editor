/**
 * Tracks every browser resource that may hold document content (object URLs,
 * canvases, cleanup callbacks) so that closing a document releases all of it.
 * Nothing in this app persists document content: no IndexedDB, no
 * localStorage, no network.
 */
type Cleanup = () => void

const objectUrls = new Set<string>()
const cleanups = new Set<Cleanup>()

export function createTrackedObjectUrl(blob: Blob): string {
  const url = URL.createObjectURL(blob)
  objectUrls.add(url)
  return url
}

export function revokeTrackedObjectUrl(url: string) {
  if (objectUrls.delete(url)) URL.revokeObjectURL(url)
}

/** Registers a callback to run on releaseAll(); returns an unregister function. */
export function onRelease(cleanup: Cleanup): () => void {
  cleanups.add(cleanup)
  return () => cleanups.delete(cleanup)
}

export function releaseAll() {
  for (const url of objectUrls) URL.revokeObjectURL(url)
  objectUrls.clear()
  for (const cleanup of [...cleanups]) {
    try {
      cleanup()
    } catch (error) {
      console.warn('Cleanup failed', error)
    }
  }
  cleanups.clear()
}

/** Exposed for diagnostics and the privacy acceptance test. */
export function liveResourceCount() {
  return { objectUrls: objectUrls.size, cleanups: cleanups.size }
}
