import { beforeEach, describe, expect, it } from 'vitest'
import { editorActions, useEditorStore } from '../../src/stores/editorStore'
import { setMeasurerForTests } from '../../src/modules/text-editor/measure'
import type { EditorElement, ImageElement, TextElement } from '../../src/types/elements'
import { TEXT_DEFAULTS } from '../../src/modules/pdf-editor/elementFactory'

setMeasurerForTests(() => (s) => Array.from(s).length * 0.5)

const img = (id: string, pageId = 'p0'): ImageElement => ({
  id, type: 'image', role: 'image', pageId, assetId: 'a', x: 10, y: 10, width: 50, height: 20, rotation: 0, opacity: 1, keepAspectRatio: true,
})
const text = (id: string, t = 'hello'): TextElement => ({ ...TEXT_DEFAULTS, id, pageId: 'p0', x: 0, y: 0, width: 0, height: 0, text: t })
const state = () => useEditorStore.getState()
const ids = () => state().elements.map((e) => e.id)

describe('editor store', () => {
  beforeEach(() => editorActions.reset())

  it('records add / update / delete and undoes them', () => {
    editorActions.add(img('a'))
    editorActions.update('a', { x: 99 }, 'Move')
    editorActions.remove('a')
    expect(ids()).toEqual([])
    editorActions.undo()
    expect(ids()).toEqual(['a'])
    expect(state().elements[0].x).toBe(99)
    editorActions.undo()
    expect(state().elements[0].x).toBe(10)
    editorActions.undo()
    expect(ids()).toEqual([])
    editorActions.redo()
    editorActions.redo()
    expect(state().elements[0].x).toBe(99)
  })

  it('turns a whole drag into one undo step, and cancelling leaves no trace', () => {
    editorActions.add(img('a'))
    editorActions.beginGesture()
    for (let i = 1; i <= 20; i++) editorActions.updateTransient('a', { x: 10 + i })
    editorActions.endGesture('Move')
    expect(state().history.past).toHaveLength(2)
    editorActions.undo()
    expect(state().elements[0].x).toBe(10)

    editorActions.beginGesture()
    editorActions.updateTransient('a', { x: 500 })
    editorActions.cancelGesture()
    expect(state().elements[0].x).toBe(10)
    expect(state().history.past).toHaveLength(1)
  })

  it('discards a new empty text box without a history entry', () => {
    editorActions.beginGesture()
    editorActions.addTransient(text('t', ''))
    editorActions.startEditing('t')
    editorActions.stopEditing()
    expect(ids()).toEqual([])
    expect(state().history.past).toHaveLength(0)
  })

  it('records typing into a new text box as one "Add text" step', () => {
    editorActions.beginGesture()
    editorActions.addTransient(text('t', ''))
    editorActions.startEditing('t')
    for (const t of ['H', 'He', 'Hel', 'Hello']) editorActions.updateTransient<TextElement>('t', { text: t })
    editorActions.stopEditing()
    expect(state().history.past.map((e) => e.label)).toEqual(['Add text'])
    expect(state().elements[0]).toMatchObject({ text: 'Hello', width: 35 }) // 5 chars × 0.5 em × 14 pt
  })

  it('keeps auto-width text sized to its content', () => {
    editorActions.add(text('t', 'abcd'))
    expect(state().elements[0].width).toBeCloseTo(0) // stored as created
    editorActions.update<TextElement>('t', { text: 'abcdefgh' }, 'Edit text')
    expect(state().elements[0].width).toBeCloseTo(8 * 0.5 * 14)
  })

  it('reorders within a page only', () => {
    editorActions.add(img('a'))
    editorActions.add(img('x', 'p1'))
    editorActions.add(img('b'))
    editorActions.add(img('c'))
    // Only the page's own slots are reused: x (another page) keeps its place.
    editorActions.reorder('a', 'forward')
    expect(ids()).toEqual(['b', 'x', 'a', 'c'])
    editorActions.reorder('a', 'front')
    expect(ids()).toEqual(['b', 'x', 'c', 'a'])
    editorActions.reorder('a', 'back')
    expect(ids()).toEqual(['a', 'x', 'b', 'c'])
    editorActions.reorder('a', 'backward') // already at the back of its page
    expect(ids()).toEqual(['a', 'x', 'b', 'c'])
  })

  it('duplicates with an offset and selects the copy; undo clears a stale selection', () => {
    editorActions.add(img('a'))
    const copy = editorActions.duplicate('a')!
    expect(state().selectedId).toBe(copy)
    expect(state().elements[1]).toMatchObject({ x: 22, y: 22 })
    editorActions.undo()
    expect(state().selectedId).toBeNull()
  })

  it('moved area: cover at the bottom, picture on top; they are removed together and undone in one step', () => {
    editorActions.add(img('a'))
    const cover: EditorElement = { id: 'cv', type: 'shape', shape: 'rect', role: 'whiteout', pageId: 'p0', x: 10, y: 10, width: 50, height: 40, rotation: 0, opacity: 1, strokeColor: null, strokeWidth: 0, fillColor: '#ffffff' }
    const picture: EditorElement = { ...(img('pic') as ImageElement), area: { coverId: 'cv' } }
    editorActions.moveArea(cover, picture)
    expect(ids()).toEqual(['cv', 'a', 'pic'])
    expect(state().selectedId).toBe('pic')
    editorActions.remove('pic')
    expect(ids()).toEqual(['a'])
    editorActions.undo()
    editorActions.remove('cv')
    expect(ids()).toEqual(['a'])
    editorActions.undo()
    const copy = editorActions.duplicate('pic')!
    expect((editorActions.getElement(copy) as ImageElement).area).toBeUndefined()
    editorActions.undo()
    editorActions.undo()
    expect(ids()).toEqual(['a'])
  })
})
