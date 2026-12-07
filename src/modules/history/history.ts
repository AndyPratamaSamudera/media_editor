/**
 * Snapshot history over the element model. Elements are small plain objects
 * (image bytes live in the asset store), and unchanged elements are shared
 * between snapshots, so each entry costs little.
 */
export interface HistoryEntry<T> {
  /** State before the change. */
  state: T
  /** What the change did, e.g. "Move", shown as "Undo Move". */
  label: string
  /** Consecutive changes with the same key within COALESCE_MS merge into one step. */
  coalesceKey?: string
  time: number
}

export interface History<T> {
  past: HistoryEntry<T>[]
  future: HistoryEntry<T>[]
}

export const MAX_HISTORY = 200
export const COALESCE_MS = 1000

export function emptyHistory<T>(): History<T> {
  return { past: [], future: [] }
}

export function record<T>(h: History<T>, before: T, label: string, coalesceKey?: string, now = Date.now()): History<T> {
  const last = h.past[h.past.length - 1]
  if (coalesceKey && last && last.coalesceKey === coalesceKey && now - last.time < COALESCE_MS) {
    return { past: [...h.past.slice(0, -1), { ...last, time: now }], future: [] }
  }
  const past = [...h.past, { state: before, label, coalesceKey, time: now }]
  if (past.length > MAX_HISTORY) past.splice(0, past.length - MAX_HISTORY)
  return { past, future: [] }
}

export function undo<T>(h: History<T>, current: T): { history: History<T>; state: T } | null {
  const entry = h.past[h.past.length - 1]
  if (!entry) return null
  return {
    state: entry.state,
    history: { past: h.past.slice(0, -1), future: [...h.future, { ...entry, state: current, coalesceKey: undefined }] },
  }
}

export function redo<T>(h: History<T>, current: T): { history: History<T>; state: T } | null {
  const entry = h.future[h.future.length - 1]
  if (!entry) return null
  return {
    state: entry.state,
    history: { past: [...h.past, { ...entry, state: current, coalesceKey: undefined }], future: h.future.slice(0, -1) },
  }
}
