/// <reference lib="webworker" />
import { runImageJob, type ImageJob } from '../modules/image/imageJob'

/**
 * Runs pixel work (background removal, trimming) off the main thread so the
 * editor stays responsive with large scans. Images never leave the browser.
 */
self.onmessage = async (e: MessageEvent<{ id: number; job: ImageJob }>) => {
  const { id, job } = e.data
  try {
    const result = await runImageJob(job, (w, h) => new OffscreenCanvas(w, h))
    self.postMessage({ id, ok: true, result })
  } catch (error) {
    self.postMessage({ id, ok: false, error: String((error as Error)?.message ?? error) })
  }
}
