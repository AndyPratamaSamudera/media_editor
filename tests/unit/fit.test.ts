import { describe, expect, it } from 'vitest'
import { fitZoom } from '../../src/modules/pdf-renderer/fit'
import { CSS_UNITS } from '../../src/modules/pdf-renderer/coordinates'
import { VIEW_PADDING } from '../../src/modules/pdf-renderer/layout'

const A4 = { width: 595.28, height: 841.89 }
const phone = { width: 390, height: 780 }

describe('fitZoom', () => {
  it('auto never upscales past 100 % on large screens', () => {
    expect(fitZoom('auto', A4, { width: 2000, height: 1200 })).toBe(1)
  })
  it('width fits the widest page so mixed documents do not scroll sideways', () => {
    const z = fitZoom('width', A4, phone, 792)
    expect(792 * CSS_UNITS * z).toBeCloseTo(phone.width - VIEW_PADDING * 2)
  })
  it('page fits the whole current page', () => {
    const z = fitZoom('page', A4, { width: 1400, height: 800 })
    expect(A4.height * CSS_UNITS * z).toBeCloseTo(800 - VIEW_PADDING * 2)
  })
})
