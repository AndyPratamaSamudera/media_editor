import type { EditorElement } from '../../types/elements'
import type { DisplayPage } from '../../types/pages'
import { baseToDisplay, displayToBase, type QuarterTurn } from '../pdf-renderer/pageRotation'
import { center, normalizeRotation, type Box } from './geometry'
import { elementBox } from './elementBox'

/**
 * Elements live in the page space of the unturned source page ("base"), and a
 * page the user turned turns them with it. People, however, think in what they
 * see: these helpers express an element's box in the displayed (turned) page —
 * for the properties panel, and to make new text and images upright on screen.
 *
 * The box keeps its own width and height; its centre moves with the page and
 * the page's turn is added to its rotation. An element that looks upright on a
 * page turned 90° is therefore stored with rotation −90°.
 */
export interface PageFrame {
  baseWidth: number
  baseHeight: number
  rotation: QuarterTurn
}

export const frameOf = (page: DisplayPage): PageFrame => ({ baseWidth: page.baseWidth, baseHeight: page.baseHeight, rotation: page.ref.rotation })

export function toDisplayBox(box: Box, f: PageFrame): Box {
  if (!f.rotation) return box
  const c = baseToDisplay(center(box), f.baseWidth, f.baseHeight, f.rotation)
  return { x: c.x - box.width / 2, y: c.y - box.height / 2, width: box.width, height: box.height, rotation: normalizeRotation(box.rotation + f.rotation) }
}

export function toBaseBox(box: Box, f: PageFrame): Box {
  if (!f.rotation) return box
  const c = displayToBase(center(box), f.baseWidth, f.baseHeight, f.rotation)
  return { x: c.x - box.width / 2, y: c.y - box.height / 2, width: box.width, height: box.height, rotation: normalizeRotation(box.rotation - f.rotation) }
}

/**
 * Takes an element whose x, y and rotation describe where it should appear on
 * the displayed page, and returns it in base space.
 */
export function fromDisplayPlacement<T extends EditorElement>(el: T, f: PageFrame): T {
  if (!f.rotation || el.type === 'line' || el.type === 'ink' || el.type === 'markup') return el
  const b = toBaseBox(elementBox(el), f)
  return { ...el, x: b.x, y: b.y, rotation: b.rotation }
}
