/** Pure helpers for the export dialog: file names and page ranges. */

/** "report.pdf" -> "report-edited.pdf"; extracts get the page numbers. */
export function exportFileName(original: string, pageNumbers: number[] | null): string {
  const base = original.replace(/\.pdf$/i, '').replace(/[\\/:*?"<>|]+/g, '_').trim() || 'document'
  if (!pageNumbers) return `${base}-edited.pdf`
  return `${base}-pages-${formatPageRanges(pageNumbers).replace(/\s/g, '').replace(/,/g, '_')}.pdf`
}

/** [1,2,3,5] -> "1-3, 5" */
export function formatPageRanges(numbers: number[]): string {
  const sorted = [...new Set(numbers)].sort((a, b) => a - b)
  const parts: string[] = []
  for (let i = 0; i < sorted.length; i++) {
    let j = i
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++
    parts.push(i === j ? `${sorted[i]}` : `${sorted[i]}-${sorted[j]}`)
    i = j
  }
  return parts.join(', ')
}

/** "1-3, 5" -> [1,2,3,5]; null if malformed or out of range. */
export function parsePageRanges(text: string, pageCount: number): number[] | null {
  const out = new Set<number>()
  const parts = text.split(/[,;]/).map((p) => p.trim()).filter(Boolean)
  if (!parts.length) return null
  for (const part of parts) {
    const m = /^(\d+)\s*(?:[-–]\s*(\d+))?$/.exec(part)
    if (!m) return null
    const a = Number(m[1])
    const b = m[2] ? Number(m[2]) : a
    if (a < 1 || b < 1 || a > pageCount || b > pageCount) return null
    for (let i = Math.min(a, b); i <= Math.max(a, b); i++) out.add(i)
  }
  return [...out].sort((x, y) => x - y)
}
