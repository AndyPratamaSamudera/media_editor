import { describe, expect, it } from 'vitest'
import { exportFileName, formatPageRanges, parsePageRanges } from '../../src/modules/export/pageRanges'

describe('export page ranges and file names', () => {
  it('formats and parses ranges', () => {
    expect(formatPageRanges([5, 1, 2, 3, 3])).toBe('1-3, 5')
    expect(parsePageRanges('1-3, 5', 6)).toEqual([1, 2, 3, 5])
    expect(parsePageRanges('3-1', 6)).toEqual([1, 2, 3])
    expect(parsePageRanges('7', 6)).toBeNull()
    expect(parsePageRanges('a-b', 6)).toBeNull()
    expect(parsePageRanges('', 6)).toBeNull()
  })
  it('names exports after the original', () => {
    expect(exportFileName('Report.PDF', null)).toBe('Report-edited.pdf')
    expect(exportFileName('a/b:c.pdf', [2, 3])).toBe('a_b_c-pages-2-3.pdf')
    expect(exportFileName('x.pdf', [1, 3, 4])).toBe('x-pages-1_3-4.pdf')
  })
})
