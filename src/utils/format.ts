export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB']
  let value = bytes / 1024
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  return `${value.toFixed(value < 10 ? 1 : 0)} ${units[unit]}`
}

export function formatPercent(zoom: number): string {
  return `${Math.round(zoom * 100)}%`
}

/** Points to a human readable physical size, e.g. "210 × 297 mm (A4)". */
export function describePageSize(widthPt: number, heightPt: number): string {
  const mm = (pt: number) => Math.round((pt / 72) * 25.4)
  const w = mm(widthPt)
  const h = mm(heightPt)
  const named = PAGE_NAMES.find(([, a, b]) => (Math.abs(a - w) <= 2 && Math.abs(b - h) <= 2) || (Math.abs(a - h) <= 2 && Math.abs(b - w) <= 2))
  return `${w} × ${h} mm${named ? ` (${named[0]})` : ''}`
}

const PAGE_NAMES: [string, number, number][] = [
  ['A3', 297, 420],
  ['A4', 210, 297],
  ['A5', 148, 210],
  ['Letter', 216, 279],
  ['Legal', 216, 356],
  ['F4', 215, 330],
]

export function stripPdfExtension(name: string): string {
  return name.replace(/\.pdf$/i, '')
}
