import { describe, expect, it } from 'vitest'
import { corners, normalizeRotation, resizeBox, resizeKeepingTopLeft, rotationTowards, clampCenterToPage, type Box } from '../../src/modules/pdf-editor/geometry'

const near = (a: { x: number; y: number }, b: { x: number; y: number }) => {
  expect(a.x).toBeCloseTo(b.x, 6)
  expect(a.y).toBeCloseTo(b.y, 6)
}

describe('resizeBox', () => {
  const box: Box = { x: 100, y: 100, width: 200, height: 100, rotation: 0 }

  it('drags the south-east corner with the north-west corner fixed', () => {
    const r = resizeBox(box, 'se', { x: 350, y: 260 })
    expect(r).toMatchObject({ x: 100, y: 100, width: 250, height: 160 })
  })

  it('drags the west edge with the east edge fixed', () => {
    const r = resizeBox(box, 'w', { x: 50, y: 999 })
    expect(r).toMatchObject({ x: 50, y: 100, width: 250, height: 100 })
  })

  it('keeps the aspect ratio when asked', () => {
    const r = resizeBox(box, 'se', { x: 500, y: 150 }, { keepAspectRatio: true })
    expect(r.width / r.height).toBeCloseTo(2)
    expect(r.width).toBeCloseTo(400)
  })

  it('never flips past the anchor', () => {
    const r = resizeBox(box, 'se', { x: 0, y: 0 }, { minWidth: 5, minHeight: 5 })
    expect(r).toMatchObject({ x: 100, y: 100, width: 5, height: 5 })
  })

  it.each([30, 90, -135, 180])('keeps the opposite corner fixed on the page for rotation %i°', (rotation) => {
    const b: Box = { ...box, rotation }
    const fixedBefore = corners(b)[0] // nw is opposite of se
    const se = corners(b)[2]
    const r = resizeBox(b, 'se', { x: se.x + 37, y: se.y - 12 })
    near(corners(r)[0], fixedBefore)
    expect(r.rotation).toBe(rotation)
  })

  it('pointer at the dragged corner reproduces the box', () => {
    const b: Box = { ...box, rotation: 47 }
    const r = resizeBox(b, 'se', corners(b)[2])
    expect(r.width).toBeCloseTo(200)
    expect(r.height).toBeCloseTo(100)
    near({ x: r.x, y: r.y }, { x: 100, y: 100 })
  })
})

describe('rotation helpers', () => {
  const b: Box = { x: 0, y: 0, width: 100, height: 100, rotation: 0 }
  it('points the top of the box at the pointer', () => {
    expect(rotationTowards(b, { x: 50, y: -100 })).toBe(0)
    expect(rotationTowards(b, { x: 200, y: 50 })).toBe(90)
    expect(rotationTowards(b, { x: 50, y: 200 })).toBe(180)
    expect(rotationTowards(b, { x: -100, y: 50 })).toBe(-90)
  })
  it('snaps to 15° steps', () => {
    expect(rotationTowards(b, { x: 60, y: -100 }, true) % 15).toBe(0)
  })
  it('normalises into (-180, 180]', () => {
    expect(normalizeRotation(370)).toBe(10)
    expect(normalizeRotation(-190)).toBe(170)
    expect(normalizeRotation(-0)).toBe(0)
  })
  it('keeps the visual top-left fixed when a rotated box changes size', () => {
    const r: Box = { x: 10, y: 20, width: 100, height: 40, rotation: 33 }
    near(corners(resizeKeepingTopLeft(r, 180, 70))[0], corners(r)[0])
  })
  it('clamps the centre onto the page', () => {
    const r = clampCenterToPage({ x: 900, y: -500, width: 100, height: 100, rotation: 0 }, 600, 800)
    expect(r.x + 50).toBe(600)
    expect(r.y + 50).toBe(0)
  })
})
