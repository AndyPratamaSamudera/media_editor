import type { EditorElement } from '../../types/elements'
import type { Box } from './geometry'
import { resizeKeepingTopLeft } from './geometry'
import { textLayoutOf } from '../text-editor/measure'
import { lineBounds } from './shapes'

/**
 * The element's real box. Text boxes take their size from the text layout
 * (auto width, and height always), so every consumer — view, selection,
 * properties, export — must go through this instead of reading width/height.
 */
export function elementBox(el: EditorElement): Box {
  if (el.type === 'text') {
    const layout = textLayoutOf(el)
    return { x: el.x, y: el.y, width: layout.width, height: layout.height, rotation: el.rotation }
  }
  if (el.type === 'line') return { ...lineBounds(el.x1, el.y1, el.x2, el.y2), rotation: 0 }
  return { x: el.x, y: el.y, width: el.width, height: el.height, rotation: el.rotation }
}

/**
 * Applies a patch. For text, a change that alters the box size (typing,
 * font, size) keeps the visual top-left corner fixed, so rotated text does not
 * wander while you type. Stored width/height of text are kept in sync.
 */
export function applyPatch<T extends EditorElement>(el: T, patch: Partial<T>): T {
  const next = { ...el, ...patch } as T
  if (next.type === 'line') return { ...next, ...lineBounds(next.x1, next.y1, next.x2, next.y2) }
  if (next.type !== 'text') return next
  const before = elementBox(el)
  const after = elementBox(next)
  const geometryPatched = 'x' in patch || 'y' in patch
  let result = { ...next, width: after.width, height: after.height } as T
  if (!geometryPatched && next.rotation !== 0 && (before.width !== after.width || before.height !== after.height)) {
    const moved = resizeKeepingTopLeft(before, after.width, after.height)
    result = { ...result, x: moved.x, y: moved.y }
  }
  return result
}

/** Patch that moves an element by (dx, dy), including geometry stored besides x/y (line endpoints, markup rects). */
export function moveElementPatch(el: EditorElement, dx: number, dy: number): Partial<EditorElement> {
  const patch: Record<string, unknown> = { x: el.x + dx, y: el.y + dy }
  if (el.type === 'line') Object.assign(patch, { x1: el.x1 + dx, y1: el.y1 + dy, x2: el.x2 + dx, y2: el.y2 + dy })
  if (el.type === 'markup') patch.rects = el.rects.map((r) => ({ ...r, x: r.x + dx, y: r.y + dy }))
  return patch as Partial<EditorElement>
}
