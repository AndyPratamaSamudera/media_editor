// Reads every bundled font with fontkit (the parser pdf-lib embeds with) and
// writes the vertical metrics and character coverage the editor needs.
// Display (CSS @font-face overrides) and export both use these numbers, so
// baselines and underlines land in the same place on screen and in the PDF.
import fontkit from '@pdf-lib/fontkit'
import { readFileSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const FILES = {
  liberationSans: 'LiberationSans',
  liberationSerif: 'LiberationSerif',
  liberationMono: 'LiberationMono',
  carlito: 'Carlito',
  roboto: 'Roboto',
}
const STYLES = ['Regular', 'Bold', 'Italic', 'BoldItalic']

/** Compresses a sorted code point list into [start, end] ranges. */
function toRanges(points) {
  const out = []
  for (const p of points) {
    const last = out[out.length - 1]
    if (last && p === last[1] + 1) last[1] = p
    else out.push([p, p])
  }
  return out
}

const metrics = {}
for (const [face, base] of Object.entries(FILES)) {
  metrics[face] = {}
  for (const style of STYLES) {
    const file = `${base}-${style}.ttf`
    const font = fontkit.create(readFileSync(join(root, 'public/fonts', file)))
    const upm = font.unitsPerEm
    metrics[face][style] = {
      file,
      ascent: font.ascent / upm,
      descent: Math.abs(font.descent) / upm,
      underlinePosition: font.underlinePosition / upm,
      underlineThickness: font.underlineThickness / upm,
      coverage: toRanges([...new Set(font.characterSet)].sort((a, b) => a - b)),
    }
  }
}
const target = join(root, 'src/modules/fonts/fontMetrics.json')
writeFileSync(target, JSON.stringify(metrics))
console.log('font metrics written to', target)
