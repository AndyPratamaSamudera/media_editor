import { runImageJob, type ImageJob, type ImageJobResult } from './imageJob'

/**
 * Runs image jobs in a Web Worker when the browser supports OffscreenCanvas
 * there; otherwise on the main thread. Either way, nothing leaves the device.
 */
let worker: Worker | null = null
let workerBroken = false
let nextId = 0
const pending = new Map<number, { resolve: (r: ImageJobResult) => void; reject: (e: Error) => void }>()

function getWorker(): Worker | null {
  if (workerBroken || typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') return null
  if (!worker) {
    try {
      worker = new Worker(new URL('../../workers/imageProcessing.worker.ts', import.meta.url), { type: 'module' })
      worker.onmessage = (e: MessageEvent<{ id: number; ok: boolean; result?: ImageJobResult; error?: string }>) => {
        const p = pending.get(e.data.id)
        if (!p) return
        pending.delete(e.data.id)
        if (e.data.ok) p.resolve(e.data.result!)
        else p.reject(new Error(e.data.error))
      }
      worker.onerror = () => {
        workerBroken = true
        for (const p of pending.values()) p.reject(new Error('Image worker failed'))
        pending.clear()
        worker?.terminate()
        worker = null
      }
    } catch {
      workerBroken = true
      return null
    }
  }
  return worker
}

export function processImage(job: ImageJob): Promise<ImageJobResult> {
  const w = getWorker()
  if (!w) return runImageJob(job, (width, height) => Object.assign(document.createElement('canvas'), { width, height }))
  return new Promise((resolve, reject) => {
    const id = ++nextId
    pending.set(id, { resolve, reject })
    w.postMessage({ id, job })
  })
}

/** Stops the worker (document closed). */
export function terminateImageWorker() {
  worker?.terminate()
  worker = null
  pending.clear()
}
