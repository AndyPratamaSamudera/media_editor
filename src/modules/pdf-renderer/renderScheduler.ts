import { RenderCancelled } from './renderPage'

/**
 * Priority queue for render work. pdf.js has a single worker, so without
 * ordering, 40 thumbnails could delay the page the user is looking at.
 * Lower number = more urgent.
 */
export const Priority = {
  visible: 0,
  prefetch: 1,
  thumbnail: 2,
} as const

interface Job<T> {
  priority: number
  seq: number
  run: () => { promise: Promise<T>; cancel: () => void }
  resolve: (value: T) => void
  reject: (reason: unknown) => void
  started: boolean
  cancelled: boolean
  cancelRunning?: () => void
}

const MAX_CONCURRENT = 2
const queue: Job<unknown>[] = []
let running = 0
let seq = 0

export interface ScheduledRender<T> {
  promise: Promise<T>
  cancel: () => void
}

export function scheduleRender<T>(
  priority: number,
  run: () => { promise: Promise<T>; cancel: () => void },
): ScheduledRender<T> {
  let job!: Job<T>
  const promise = new Promise<T>((resolve, reject) => {
    job = { priority, seq: seq++, run, resolve, reject, started: false, cancelled: false }
  })
  queue.push(job as Job<unknown>)
  pump()
  return {
    promise,
    cancel: () => {
      if (job.cancelled) return
      job.cancelled = true
      if (job.started) {
        job.cancelRunning?.()
      } else {
        const i = queue.indexOf(job as Job<unknown>)
        if (i >= 0) queue.splice(i, 1)
        job.reject(new RenderCancelled())
      }
    },
  }
}

function pump() {
  while (running < MAX_CONCURRENT && queue.length) {
    let best = 0
    for (let i = 1; i < queue.length; i++) {
      const a = queue[i]
      const b = queue[best]
      if (a.priority < b.priority || (a.priority === b.priority && a.seq > b.seq)) best = i
    }
    // Same priority: newest first — the most recent request is what the user scrolled to.
    const job = queue.splice(best, 1)[0]
    job.started = true
    running++
    let handle: { promise: Promise<unknown>; cancel: () => void }
    try {
      handle = job.run()
    } catch (error) {
      running--
      job.reject(error)
      continue
    }
    job.cancelRunning = handle.cancel
    handle.promise.then(job.resolve, job.reject).finally(() => {
      running--
      pump()
    })
  }
}

/** Drops all queued (not yet started) work, e.g. when the document closes. */
export function clearRenderQueue() {
  for (const job of queue.splice(0)) {
    job.cancelled = true
    job.reject(new RenderCancelled())
  }
}
