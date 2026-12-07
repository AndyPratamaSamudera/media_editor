import { describe, expect, it } from 'vitest'
import type { EditorElement } from '../../src/types/elements'
import { layerGroupOf, moveInGroup, paintOrder } from '../../src/modules/pdf-editor/layers'

const base = { rotation: 0, opacity: 1, x: 0, y: 0, width: 10, height: 10 }
const img = (id: string, pageId = 'a'): EditorElement => ({ ...base, id, pageId, type: 'image', role: 'stamp', assetId: id, keepAspectRatio: true })
const red = (id: string, pageId = 'a'): EditorElement => ({ ...base, id, pageId, type: 'shape', shape: 'rect', role: 'redaction', strokeColor: null, strokeWidth: 0, fillColor: '#000' })
const note = (id: string, pageId = 'a'): EditorElement => ({ ...base, id, pageId, type: 'note', text: '', color: '#ff0' })
const ids = (els: EditorElement[]) => els.map((e) => e.id).join(' ')

describe('layers', () => {
  it('paints redactions first and comments last, otherwise in list order', () => {
    const els = [note('n'), img('i1'), red('r'), img('i2')]
    expect(ids(paintOrder(els))).toBe('r i1 i2 n')
    expect(els.map(layerGroupOf)).toEqual([2, 1, 0, 1])
  })

  it('moves within the group on the same page only, keeping other slots', () => {
    const els = [img('i1'), img('x', 'b'), red('r'), img('i2'), img('i3')]
    expect(ids(moveInGroup(els, 'i1', 2)!)).toBe('i2 x r i3 i1')
    expect(ids(moveInGroup(els, 'i3', 0)!)).toBe('i3 x r i1 i2')
    // Clamped to the group; a redaction cannot leave its group.
    expect(ids(moveInGroup(els, 'i1', 99)!)).toBe('i2 x r i3 i1')
    expect(moveInGroup(els, 'r', 5)).toBeNull()
    expect(moveInGroup(els, 'i1', 0)).toBeNull()
  })
})
