// Copies runtime assets into public/ so they are served from our own origin:
//  - pdf.js: CMaps, standard fonts, wasm image decoders, ICC profiles
//  - Tesseract (OCR): worker, LSTM-only wasm cores, English + Indonesian models
// Nothing is fetched from a CDN: documents never cause third-party requests.
import { copyFileSync, cpSync, existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const nm = join(root, 'node_modules')

const pdfjsSrc = join(nm, 'pdfjs-dist')
const pdfjsDest = join(root, 'public', 'pdfjs')
mkdirSync(pdfjsDest, { recursive: true })
for (const dir of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
  const from = join(pdfjsSrc, dir)
  if (existsSync(from)) cpSync(from, join(pdfjsDest, dir), { recursive: true })
}
console.log('pdf.js assets copied to public/pdfjs')

const ocrDest = join(root, 'public', 'tesseract')
mkdirSync(join(ocrDest, 'lang'), { recursive: true })
copyFileSync(join(nm, 'tesseract.js', 'dist', 'worker.min.js'), join(ocrDest, 'worker.min.js'))
for (const variant of ['', '-simd', '-relaxedsimd']) {
  const file = `tesseract-core${variant}-lstm.wasm.js`
  copyFileSync(join(nm, 'tesseract.js-core', file), join(ocrDest, file))
}
for (const lang of ['eng', 'ind']) {
  copyFileSync(join(nm, '@tesseract.js-data', lang, '4.0.0_best_int', `${lang}.traineddata.gz`), join(ocrDest, 'lang', `${lang}.traineddata.gz`))
}
console.log('Tesseract assets copied to public/tesseract')
