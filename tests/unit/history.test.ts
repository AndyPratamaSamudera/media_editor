import { describe, expect, it } from 'vitest'
import { emptyHistory, record, redo, undo, MAX_HISTORY } from '../../src/modules/history/history'

describe('history', () => {
  it('undoes and redoes in order', () => {
    let h = emptyHistory<number>()
    h = record(h, 0, 'a', undefined, 0)
    h = record(h, 1, 'b', undefined, 5000)
    let r = undo(h, 2)!
    expect(r.state).toBe(1)
    r = undo(r.history, r.state)!
    expect(r.state).toBe(0)
    expect(undo(r.history, r.state)).toBeNull()
    const again = redo(r.history, r.state)!
    expect(again.state).toBe(1)
  })
  it('coalesces rapid changes with the same key into one step', () => {
    let h = emptyHistory<number>()
    h = record(h, 0, 'Opacity', 'opacity', 1000)
    h = record(h, 1, 'Opacity', 'opacity', 1500)
    h = record(h, 2, 'Opacity', 'opacity', 1900)
    expect(h.past).toHaveLength(1)
    expect(undo(h, 3)!.state).toBe(0)
    h = record(h, 3, 'Opacity', 'opacity', 9000) // too late: new step
    expect(h.past).toHaveLength(2)
  })
  it('a new change clears redo', () => {
    let h = record(emptyHistory<number>(), 0, 'a')
    h = undo(h, 1)!.history
    expect(h.future).toHaveLength(1)
    h = record(h, 0, 'b')
    expect(h.future).toHaveLength(0)
  })
  it('caps its length', () => {
    let h = emptyHistory<number>()
    for (let i = 0; i < MAX_HISTORY + 50; i++) h = record(h, i, 'x', undefined, i * 5000)
    expect(h.past).toHaveLength(MAX_HISTORY)
    expect(h.past[0].state).toBe(50)
  })
})
