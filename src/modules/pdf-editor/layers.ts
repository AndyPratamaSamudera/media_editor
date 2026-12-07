import type { EditorElement } from '../../types/elements'

/**
 * Paint order of a page, the same in the editor and in the exported file.
 * A page has three layer groups, bottom to top:
 *
 *  0 redactions — applied first: the export rasterises the page with the
 *    boxes filled, then draws everything else on top;
 *  1 objects    — text, images, signatures, stamps, shapes, lines, drawings,
 *    drawn into the page content in the order of the element list;
 *  2 comments   — highlights / underlines / strikethroughs and notes, which
 *    become PDF annotations, and viewers always show annotations above the
 *    page content.
 *
 * Order changes therefore stay within a group.
 */
export type LayerGroup = 0 | 1 | 2
export const LAYER_GROUP_NAMES: Record<LayerGroup, string> = { 0: 'Redactions', 1: 'Objects', 2: 'Comments & markup' }

export const isRedaction = (e: EditorElement) => e.type === 'shape' && e.role === 'redaction'

export function layerGroupOf(e: EditorElement): LayerGroup {
  if (isRedaction(e)) return 0
  return e.type === 'markup' || e.type === 'note' ? 2 : 1
}

/** Bottom to top. */
export function paintOrder(elements: EditorElement[]): EditorElement[] {
  let mixed = false
  for (let i = 1; i < elements.length && !mixed; i++) mixed = layerGroupOf(elements[i]) < layerGroupOf(elements[i - 1])
  if (!mixed) return elements
  return [0, 1, 2].flatMap((g) => elements.filter((e) => layerGroupOf(e) === g))
}

/** The elements of `el`'s page in its layer group, bottom to top. */
export function layerGroup(elements: EditorElement[], el: EditorElement): EditorElement[] {
  const g = layerGroupOf(el)
  return elements.filter((e) => e.pageId === el.pageId && layerGroupOf(e) === g)
}

/**
 * Element list with `id` moved to position `to` (0 = bottom) of its layer
 * group. Other pages and other groups keep their slots. Returns null when
 * nothing changes.
 */
export function moveInGroup(elements: EditorElement[], id: string, to: number): EditorElement[] | null {
  const el = elements.find((e) => e.id === id)
  if (!el) return null
  const group = layerGroup(elements, el)
  const from = group.indexOf(el)
  const target = Math.max(0, Math.min(group.length - 1, to))
  if (target === from) return null
  const order = group.filter((e) => e !== el)
  order.splice(target, 0, el)
  const slots = new Set(group)
  let k = 0
  return elements.map((e) => (slots.has(e) ? order[k++] : e))
}
