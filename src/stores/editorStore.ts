import { create } from 'zustand'
import type { EditorElement, ElementId } from '../types/elements'
import type { PageRef } from '../types/pages'
import { emptyHistory, record, redo, undo, type History } from '../modules/history/history'
import { layerGroup, moveInGroup } from '../modules/pdf-editor/layers'
import { applyPatch } from '../modules/pdf-editor/elementBox'
import { normalizeRotation } from '../modules/pdf-renderer/pageRotation'

type Elements = EditorElement[]

/** Everything that undo/redo restores: the elements and the page list. */
export interface DocSnapshot {
  elements: Elements
  pages: PageRef[]
}

interface EditorState extends DocSnapshot {
  /** All elements of the document, in z-order (later = on top). */
  elements: Elements
  /** Pages in document order. */
  pages: PageRef[]
  selectedId: ElementId | null
  /** Text element currently open in the inline editor. */
  editingId: ElementId | null
  history: History<DocSnapshot>
  /** State at the start of a running gesture (drag, typing), or null. */
  gestureBase: DocSnapshot | null
}

const initial = (): EditorState => ({
  elements: [],
  pages: [],
  selectedId: null,
  editingId: null,
  history: emptyHistory(),
  gestureBase: null,
})

export const useEditorStore = create<EditorState>(initial)

const get = useEditorStore.getState
const set = useEditorStore.setState

let idCounter = 0
export function newElementId(): ElementId {
  idCounter += 1
  return `el-${Date.now().toString(36)}-${idCounter}`
}
export function newPageId(): string {
  idCounter += 1
  return `pg-${Date.now().toString(36)}-${idCounter}`
}

const snapshot = (): DocSnapshot => ({ elements: get().elements, pages: get().pages })

function commit(next: Partial<DocSnapshot>, label: string, coalesceKey?: string) {
  const s = get()
  if (s.gestureBase) {
    // Inside a gesture the change is folded into the gesture's single entry.
    set(next)
    return
  }
  set({ ...next, history: record(s.history, snapshot(), label, coalesceKey) })
}

function mapElement(id: ElementId, fn: (el: EditorElement) => EditorElement): Elements {
  return get().elements.map((el) => (el.id === id ? fn(el) : el))
}

/** Keeps selection/editing pointing at elements that still exist (after undo etc.). */
function reconcileSelection() {
  const { elements, selectedId, editingId } = get()
  const exists = (id: ElementId | null) => id !== null && elements.some((e) => e.id === id)
  set({ selectedId: exists(selectedId) ? selectedId : null, editingId: exists(editingId) ? editingId : null })
}

const ADD_LABEL: Record<EditorElement['type'], string> = {
  text: 'Add text',
  image: 'Add image',
  shape: 'Add shape',
  line: 'Add line',
  ink: 'Draw',
  markup: 'Mark text',
  note: 'Add note',
}

export const editorActions = {
  getElement(id: ElementId | null): EditorElement | undefined {
    return id ? get().elements.find((e) => e.id === id) : undefined
  },

  select(id: ElementId | null) {
    if (get().selectedId !== id) set({ selectedId: id })
  },

  add(el: EditorElement, label = ADD_LABEL[el.type]) {
    commit({ elements: [...get().elements, el] }, label)
    set({ selectedId: el.id })
  },

  /** Adds several elements as one history step; selects the last one unless told otherwise. */
  addMany(els: EditorElement[], label: string, selectId: ElementId | null = els[els.length - 1]?.id ?? null) {
    if (!els.length) return
    commit({ elements: [...get().elements, ...els] }, label)
    set({ selectedId: selectId })
  },

  update<T extends EditorElement>(id: ElementId, patch: Partial<T>, label = 'Change', coalesceKey?: string) {
    const target = editorActions.getElement(id)
    if (!target) return
    const changed = Object.entries(patch).some(([k, v]) => (target as unknown as Record<string, unknown>)[k] !== v)
    if (!changed) return
    commit(
      { elements: mapElement(id, (el) => applyPatch(el, patch as Partial<EditorElement>)) },
      label,
      coalesceKey ? `${coalesceKey}:${id}` : undefined,
    )
  },

  remove(id: ElementId) {
    const el = editorActions.getElement(id)
    if (!el) return
    // Replacement text / a moved area and its cover belong together: removing one removes both.
    const partner = el.type === 'text' && el.replaces ? el.replaces.coverId : el.type === 'image' && el.area ? el.area.coverId : null
    const coverOwner = get().elements.find(
      (e) => (e.type === 'text' && e.replaces?.coverId === id) || (e.type === 'image' && e.area?.coverId === id),
    )?.id
    const gone = new Set([id, partner, coverOwner].filter(Boolean))
    commit({ elements: get().elements.filter((e) => !gone.has(e.id)) }, 'Delete')
    reconcileSelection()
  },

  duplicate(id: ElementId): ElementId | null {
    const el = editorActions.getElement(id)
    if (!el) return null
    const copy = duplicateElement(el, el.pageId, 12)
    if (copy.type === 'text') delete copy.replaces
    if (copy.type === 'image') delete copy.area
    const elements = get().elements
    const index = elements.indexOf(el)
    commit({ elements: [...elements.slice(0, index + 1), copy, ...elements.slice(index + 1)] }, 'Duplicate')
    set({ selectedId: copy.id })
    return copy.id
  },

  /** Moves an element one step / all the way in z-order within its page's layer group. */
  reorder(id: ElementId, direction: 'forward' | 'backward' | 'front' | 'back') {
    const el = editorActions.getElement(id)
    if (!el) return
    const group = layerGroup(get().elements, el)
    const pos = group.indexOf(el)
    const to = direction === 'forward' ? pos + 1 : direction === 'backward' ? pos - 1 : direction === 'front' ? group.length - 1 : 0
    const label = { forward: 'Bring forward', backward: 'Send backward', front: 'Bring to front', back: 'Send to back' }[direction]
    editorActions.moveLayer(id, to, label)
  },

  /** Moves an element to position `to` (0 = bottom) of its page's layer group. */
  moveLayer(id: ElementId, to: number, label = 'Change layer order') {
    const elements = moveInGroup(get().elements, id, to)
    if (elements) commit({ elements }, label)
  },

  /**
   * Takes an image out of a page's own content: the page stops drawing it and
   * `el` (an image element at the same place) is added — one undo step.
   */
  liftImage(pageId: string, drawIndex: number, el: EditorElement) {
    const pages = get().pages.map((p) => (p.id === pageId ? { ...p, lifted: [...(p.lifted ?? []), drawIndex] } : p))
    commit({ pages, elements: [...get().elements, el] }, 'Move image from the PDF')
    set({ selectedId: el.id })
  },

  /**
   * "Move area": the cover goes to the bottom of the page's objects (so things
   * the user added there stay visible), the picture on top; one undo step.
   */
  moveArea(cover: EditorElement, picture: EditorElement) {
    commit({ elements: [cover, ...get().elements, picture] }, 'Move area')
    set({ selectedId: picture.id })
  },

  // ── Pages ─────────────────────────────────────────────────────────────────
  /** Sets the page list of a freshly opened document (not undoable). */
  initPages(pages: PageRef[]) {
    set({ pages })
  },

  rotatePages(ids: string[], delta: number) {
    const target = new Set(ids)
    if (!get().pages.some((p) => target.has(p.id))) return
    const pages = get().pages.map((p) => (target.has(p.id) ? { ...p, rotation: normalizeRotation(p.rotation + delta) } : p))
    commit({ pages }, ids.length > 1 ? 'Rotate pages' : 'Rotate page')
  },

  /** Moves the given pages (kept in their current relative order) so they start at `toIndex` of the remaining list. */
  movePages(ids: string[], toIndex: number) {
    const target = new Set(ids)
    const pages = get().pages
    const moving = pages.filter((p) => target.has(p.id))
    const rest = pages.filter((p) => !target.has(p.id))
    const at = Math.max(0, Math.min(rest.length, toIndex))
    const next = [...rest.slice(0, at), ...moving, ...rest.slice(at)]
    if (next.every((p, i) => p === pages[i])) return
    commit({ pages: next }, moving.length > 1 ? 'Move pages' : 'Move page')
  },

  /** Duplicates pages (with everything placed on them); each copy follows its original. Returns the new ids. */
  duplicatePages(ids: string[]): string[] {
    const target = new Set(ids)
    const pages: PageRef[] = []
    const elements = [...get().elements]
    const created: string[] = []
    for (const p of get().pages) {
      pages.push(p)
      if (!target.has(p.id)) continue
      const copy = { ...p, id: newPageId() }
      pages.push(copy)
      created.push(copy.id)
      // Copied replacement text must point at the copied cover, not the original's.
      const idMap = new Map<ElementId, ElementId>()
      const copies = get()
        .elements.filter((el) => el.pageId === p.id)
        .map((el) => {
          const c = duplicateElement(el, copy.id, 0)
          idMap.set(el.id, c.id)
          return c
        })
      for (const c of copies) {
        if (c.type === 'text' && c.replaces) c.replaces = { ...c.replaces, coverId: idMap.get(c.replaces.coverId) ?? c.replaces.coverId }
        if (c.type === 'image' && c.area) c.area = { coverId: idMap.get(c.area.coverId) ?? c.area.coverId }
        elements.push(c)
      }
    }
    if (!created.length) return []
    commit({ pages, elements }, created.length > 1 ? 'Duplicate pages' : 'Duplicate page')
    return created
  },

  /** Deletes pages and what was placed on them. The last page cannot be deleted. */
  deletePages(ids: string[]): boolean {
    const target = new Set(ids)
    const pages = get().pages.filter((p) => !target.has(p.id))
    if (!pages.length || pages.length === get().pages.length) return false
    commit(
      { pages, elements: get().elements.filter((e) => !target.has(e.pageId)) },
      ids.length > 1 ? 'Delete pages' : 'Delete page',
    )
    reconcileSelection()
    return true
  },

  insertPages(refs: PageRef[], atIndex: number) {
    if (!refs.length) return
    const pages = [...get().pages]
    pages.splice(Math.max(0, Math.min(pages.length, atIndex)), 0, ...refs)
    commit({ pages }, refs.length > 1 ? 'Insert pages' : 'Insert page')
  },

  // ── Gestures: many intermediate updates, one history entry ────────────────
  beginGesture() {
    const s = get()
    if (!s.gestureBase) set({ gestureBase: snapshot() })
  },
  /** Updates without recording history; only valid inside a gesture. */
  updateTransient<T extends EditorElement>(id: ElementId, patch: Partial<T>) {
    set({ elements: mapElement(id, (el) => applyPatch(el, patch as Partial<EditorElement>)) })
  },
  addTransient(el: EditorElement) {
    set({ elements: [...get().elements, el], selectedId: el.id })
  },
  /** Swaps a transient element for others (e.g. a selection preview for the final elements); only valid inside a gesture. */
  replaceTransient(id: ElementId, els: EditorElement[]) {
    set({ elements: [...get().elements.filter((e) => e.id !== id), ...els], selectedId: els[els.length - 1]?.id ?? null })
  },
  endGesture(label: string) {
    const s = get()
    if (!s.gestureBase) return
    const base = s.gestureBase
    set({ gestureBase: null })
    if (base.elements !== s.elements || base.pages !== s.pages) set({ history: record(s.history, base, label) })
  },
  cancelGesture() {
    const s = get()
    if (!s.gestureBase) return
    set({ ...s.gestureBase, gestureBase: null })
    reconcileSelection()
  },

  // ── Text editing ───────────────────────────────────────────────────────────
  startEditing(id: ElementId) {
    const el = editorActions.getElement(id)
    if (!el || el.type !== 'text') return
    editorActions.beginGesture()
    set({ editingId: id, selectedId: id })
  },
  stopEditing() {
    const { editingId, gestureBase } = get()
    if (!editingId) return
    const el = editorActions.getElement(editingId)
    const isNew = gestureBase !== null && !gestureBase.elements.some((e) => e.id === editingId)
    set({ editingId: null })
    if (!el || el.type !== 'text') return editorActions.endGesture('Edit text')
    // Opened PDF text but changed nothing: leave no cover and no history entry.
    if (isNew && el.replaces && el.text === el.replaces.originalText) return editorActions.cancelGesture()
    if (!el.text.trim() && !el.replaces) {
      // An empty text box is removed. If it was just created, nothing is recorded at all.
      if (isNew) return editorActions.cancelGesture()
      set({ elements: get().elements.filter((e) => e.id !== editingId) })
      editorActions.endGesture('Delete')
      reconcileSelection()
      return
    }
    // Replacement text may be emptied on purpose: the cover then just hides the original.
    editorActions.endGesture(el.replaces ? 'Edit PDF text' : isNew ? 'Add text' : 'Edit text')
  },

  // ── History ───────────────────────────────────────────────────────────────
  undo() {
    if (get().editingId) editorActions.stopEditing()
    if (get().gestureBase) return
    const r = undo(get().history, snapshot())
    if (!r) return
    set({ ...r.state, history: r.history })
    reconcileSelection()
  },
  redo() {
    if (get().editingId) editorActions.stopEditing()
    if (get().gestureBase) return
    const r = redo(get().history, snapshot())
    if (!r) return
    set({ ...r.state, history: r.history })
    reconcileSelection()
  },

  reset() {
    set(initial())
  },
}

function duplicateElement(el: EditorElement, pageId: string, offset: number): EditorElement {
  const copy = { ...el, id: newElementId(), pageId, x: el.x + offset, y: el.y + offset } as EditorElement
  if (copy.type === 'line') Object.assign(copy, { x1: copy.x1 + offset, y1: copy.y1 + offset, x2: copy.x2 + offset, y2: copy.y2 + offset })
  if (copy.type === 'markup') copy.rects = copy.rects.map((r) => ({ ...r, x: r.x + offset, y: r.y + offset }))
  return copy
}

export const hasUnsavedChanges = (s: EditorState) => s.history.past.length > 0 || s.elements.length > 0
