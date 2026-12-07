import { beforeEach, describe, expect, it } from 'vitest'
import { editorActions, useEditorStore } from '../../src/stores/editorStore'
import { setMeasurerForTests } from '../../src/modules/text-editor/measure'
import { TEXT_DEFAULTS } from '../../src/modules/pdf-editor/elementFactory'
import type { ImageElement, ShapeElement, TextElement } from '../../src/types/elements'
import type { PageRef } from '../../src/types/pages'
import { baseToDisplay, clientToBase, displayToBase, displayVectorToBase, layerTransform, normalizeRotation, type QuarterTurn } from '../../src/modules/pdf-renderer/pageRotation'
import { dropIndexAmongRest, nextPageSelection } from '../../src/modules/pages/pageSelection'

setMeasurerForTests(() => (s) => Array.from(s).length * 0.5)

const ref = (id: string, sourceIndex = 0): PageRef => ({ id, docId: 'main', sourceIndex, rotation: 0 })
const img = (id: string, pageId: string): ImageElement => ({
  id, type: 'image', role: 'image', pageId, assetId: 'a', x: 10, y: 10, width: 50, height: 20, rotation: 0, opacity: 1, keepAspectRatio: true,
})
const s = () => useEditorStore.getState()
const order = () => s().pages.map((p) => p.id)

describe('page rotation maths', () => {
  const W = 600
  const H = 800
  it('round-trips points for every quarter turn', () => {
    for (const r of [0, 90, 180, 270] as QuarterTurn[]) {
      const p = { x: 123, y: 456 }
      expect(displayToBase(baseToDisplay(p, W, H, r), W, H, r)).toEqual(p)
    }
  })
  it('turns clockwise like pdf.js /Rotate', () => {
    // Top-left of the page goes to the top-right after 90°.
    expect(baseToDisplay({ x: 0, y: 0 }, W, H, 90)).toEqual({ x: H, y: 0 })
    expect(baseToDisplay({ x: 0, y: 0 }, W, H, 270)).toEqual({ x: 0, y: W })
    expect(baseToDisplay({ x: 0, y: 0 }, W, H, 180)).toEqual({ x: W, y: H })
  })
  it('maps screen nudges into base space', () => {
    // Pressing "right" on a page turned 90° moves along base -y... i.e. towards the base top.
    const v = displayVectorToBase({ x: 1, y: 0 }, 90)
    const p = { x: 100, y: 100 }
    const d0 = baseToDisplay(p, W, H, 90)
    const d1 = baseToDisplay({ x: p.x + v.x, y: p.y + v.y }, W, H, 90)
    expect(d1.x - d0.x).toBeCloseTo(1)
    expect(d1.y - d0.y).toBeCloseTo(0)
  })
  it('converts client points with scale', () => {
    expect(clientToBase(110, 220, { left: 10, top: 20 }, 2, W, H, 0)).toEqual({ x: 50, y: 100 })
    expect(clientToBase(10 + H * 2, 20, { left: 10, top: 20 }, 2, W, H, 90)).toEqual({ x: 0, y: 0 })
  })
  it('normalises any angle to a quarter turn', () => {
    expect(normalizeRotation(-90)).toBe(270)
    expect(normalizeRotation(450)).toBe(90)
    expect(normalizeRotation(360)).toBe(0)
  })
  it('places the turned layer inside the swapped box', () => {
    const t = layerTransform(100, 200, 90, 1)
    expect(t.transform).toBe('translate(50px, -50px) rotate(90deg)')
  })
})

describe('page selection', () => {
  const all = ['a', 'b', 'c', 'd', 'e']
  it('click selects one, ctrl toggles, shift selects a range', () => {
    let r = nextPageSelection(all, new Set(), null, 'b', { toggle: false, range: false })
    expect([...r.selected]).toEqual(['b'])
    r = nextPageSelection(all, r.selected, r.anchor, 'd', { toggle: false, range: true })
    expect([...r.selected]).toEqual(['b', 'c', 'd'])
    r = nextPageSelection(all, r.selected, r.anchor, 'c', { toggle: true, range: false })
    expect([...r.selected].sort()).toEqual(['b', 'd'])
  })
  it('computes drop positions among the remaining pages', () => {
    // Dragging b,c to before e: remaining a,d,e → index 2.
    expect(dropIndexAmongRest(all, new Set(['b', 'c']), 4)).toBe(2)
    expect(dropIndexAmongRest(all, new Set(['b', 'c']), 0)).toBe(0)
  })
})

describe('page operations', () => {
  beforeEach(() => {
    editorActions.reset()
    editorActions.initPages([ref('p1', 0), ref('p2', 1), ref('p3', 2)])
  })

  it('initial pages are not an undo step', () => {
    expect(s().history.past).toHaveLength(0)
  })

  it('rotates, moves and undoes as single steps', () => {
    editorActions.rotatePages(['p2'], 90)
    editorActions.rotatePages(['p2'], 90)
    expect(s().pages[1].rotation).toBe(180)
    editorActions.rotatePages(['p2'], -270)
    expect(s().pages[1].rotation).toBe(270)
    editorActions.movePages(['p3'], 0)
    expect(order()).toEqual(['p3', 'p1', 'p2'])
    editorActions.undo()
    expect(order()).toEqual(['p1', 'p2', 'p3'])
    editorActions.undo()
    expect(s().pages[1].rotation).toBe(180)
  })

  it('moving to the same place records nothing', () => {
    editorActions.movePages(['p1'], 0)
    expect(s().history.past).toHaveLength(0)
  })

  it('deletes pages together with their elements, never the last page', () => {
    editorActions.add(img('a', 'p1'))
    editorActions.add(img('b', 'p2'))
    expect(editorActions.deletePages(['p1'])).toBe(true)
    expect(order()).toEqual(['p2', 'p3'])
    expect(s().elements.map((e) => e.id)).toEqual(['b'])
    expect(editorActions.deletePages(['p2', 'p3'])).toBe(false)
    editorActions.undo()
    expect(order()).toEqual(['p1', 'p2', 'p3'])
    expect(s().elements.map((e) => e.id)).toEqual(['a', 'b'])
  })

  it('duplicates a page with its elements, relinking text covers', () => {
    const cover: ShapeElement = {
      id: 'c', type: 'shape', shape: 'rect', role: 'text-cover', pageId: 'p1', x: 0, y: 0, width: 10, height: 10, rotation: 0, opacity: 1,
      strokeColor: null, strokeWidth: 0, fillColor: '#fff',
    }
    const t: TextElement = {
      ...TEXT_DEFAULTS, id: 't', pageId: 'p1', x: 0, y: 0, width: 0, height: 0, text: 'new',
      replaces: { blockKey: 'k', coverId: 'c', originalText: 'old', originalFont: 'Arial' },
    }
    editorActions.addMany([cover, t], 'Edit PDF text')
    const [copyId] = editorActions.duplicatePages(['p1'])
    expect(order()).toEqual(['p1', copyId, 'p2', 'p3'])
    const copies = s().elements.filter((e) => e.pageId === copyId)
    expect(copies).toHaveLength(2)
    const copyCover = copies.find((e) => e.type === 'shape')!
    const copyText = copies.find((e) => e.type === 'text') as TextElement
    expect(copyText.replaces?.coverId).toBe(copyCover.id)
    expect(copyCover.id).not.toBe('c')
    // Deleting replacement text also deletes its cover.
    editorActions.remove(copyText.id)
    expect(s().elements.filter((e) => e.pageId === copyId)).toHaveLength(0)
    expect(s().elements.filter((e) => e.pageId === 'p1')).toHaveLength(2)
  })

  it('inserts pages at a position', () => {
    editorActions.insertPages([{ id: 'x1', docId: 'ins-1', sourceIndex: 0, rotation: 0 }], 1)
    expect(order()).toEqual(['p1', 'x1', 'p2', 'p3'])
    editorActions.undo()
    expect(order()).toEqual(['p1', 'p2', 'p3'])
  })

  it('opening PDF text and changing nothing leaves no trace', () => {
    const cover = { id: 'c', type: 'shape', shape: 'rect', role: 'text-cover', pageId: 'p1', x: 0, y: 0, width: 10, height: 10, rotation: 0, opacity: 1, strokeColor: null, strokeWidth: 0, fillColor: '#fff' } as ShapeElement
    const t: TextElement = { ...TEXT_DEFAULTS, id: 't', pageId: 'p1', x: 0, y: 0, width: 0, height: 0, text: 'old', replaces: { blockKey: 'k', coverId: 'c', originalText: 'old', originalFont: 'Arial' } }
    editorActions.beginGesture()
    editorActions.addTransient(cover)
    editorActions.addTransient(t)
    editorActions.startEditing('t')
    editorActions.stopEditing()
    expect(s().elements).toHaveLength(0)
    expect(s().history.past).toHaveLength(0)

    editorActions.beginGesture()
    editorActions.addTransient(cover)
    editorActions.addTransient(t)
    editorActions.startEditing('t')
    editorActions.updateTransient<TextElement>('t', { text: 'new' })
    editorActions.stopEditing()
    expect(s().elements).toHaveLength(2)
    expect(s().history.past).toHaveLength(1)
    expect(s().history.past[0].label).toBe('Edit PDF text')
    editorActions.undo()
    expect(s().elements).toHaveLength(0)
  })
})
