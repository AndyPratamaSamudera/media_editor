// Generates test PDFs. Markers are placed with a hand-derived mapping per
// rotation — deliberately independent of src/modules/pdf-renderer/coordinates.ts —
// so the browser test checks our page-space definition against real rendering.
import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { deflateSync } from 'node:zlib'

const out = process.argv[2] ?? 'tests/fixtures'
mkdirSync(out, { recursive: true })

export const PAGES = [
  { label: 'A4 portrait', media: [595.28, 841.89], rotation: 0 },
  { label: 'Letter landscape', media: [792, 612], rotation: 0 },
  { label: 'Letter with /Rotate 90', media: [612, 792], rotation: 90 },
  { label: 'Offset crop box', media: [600, 800], crop: [50, 70, 350, 430], rotation: 0 },
  { label: 'Offset crop box + /Rotate 270', media: [600, 800], crop: [50, 70, 350, 430], rotation: 270 },
  { label: 'A5 with /Rotate 180', media: [419.53, 595.28], rotation: 180 },
]

/** Page space (y-down, as displayed) -> PDF user space, written out per rotation. */
function toPdf(view, rotation, u, v) {
  const [x0, y0, x1, y1] = view
  switch (rotation) {
    case 0: return [x0 + u, y1 - v]
    case 90: return [x0 + v, y0 + u]
    case 180: return [x1 - u, y0 + v]
    case 270: return [x1 - v, y1 - u]
  }
}

function rectInPageSpace(page, view, rotation, u0, v0, u1, v1, color) {
  const [ax, ay] = toPdf(view, rotation, u0, v0)
  const [bx, by] = toPdf(view, rotation, u1, v1)
  page.drawRectangle({ x: Math.min(ax, bx), y: Math.min(ay, by), width: Math.abs(bx - ax), height: Math.abs(by - ay), color })
}

const doc = await PDFDocument.create()
const font = await doc.embedFont(StandardFonts.Helvetica)
for (const [i, spec] of PAGES.entries()) {
  const page = doc.addPage(spec.media)
  const view = spec.crop ? [spec.crop[0], spec.crop[1], spec.crop[0] + spec.crop[2], spec.crop[1] + spec.crop[3]] : [0, 0, ...spec.media]
  if (spec.crop) page.setCropBox(...spec.crop)
  page.setRotation(degrees(spec.rotation))
  const swap = spec.rotation % 180 === 90
  const w = swap ? view[3] - view[1] : view[2] - view[0]
  const h = swap ? view[2] - view[0] : view[3] - view[1]
  // Red near the displayed top-left, blue near the displayed bottom-right.
  rectInPageSpace(page, view, spec.rotation, 60, 60, 120, 120, rgb(1, 0, 0))
  rectInPageSpace(page, view, spec.rotation, w - 120, h - 120, w - 60, h - 60, rgb(0, 0, 1))
  const [tx, ty] = toPdf(view, spec.rotation, 60, 160)
  page.drawText(`Page ${i + 1}: ${spec.label}`, { x: tx, y: ty, size: 14, font, rotate: degrees(-spec.rotation) })
}
writeFileSync(join(out, 'mixed-pages.pdf'), await doc.save())

// Encrypted copy (user password "secret") via Ghostscript.
execFileSync('gs', ['-q', '-dNOPAUSE', '-dBATCH', '-sDEVICE=pdfwrite', '-sOwnerPassword=owner', '-sUserPassword=secret',
  '-dEncryptionR=3', '-dKeyLength=128', `-sOutputFile=${join(out, 'encrypted.pdf')}`, join(out, 'mixed-pages.pdf')])

// Broken inputs.
const good = await doc.save()
writeFileSync(join(out, 'truncated.pdf'), good.slice(0, 400))
writeFileSync(join(out, 'not-a-pdf.pdf'), 'PK\x03\x04 this is really a zip file')
writeFileSync(join(out, 'notes.txt'), 'plain text')
// Transparent PNG "signature": a blue wavy stroke on a fully transparent background.
writeFileSync(join(out, 'signature.png'), makeSignaturePng(240, 90))

// ── Phase 4 fixtures ────────────────────────────────────────────────────────
// text.pdf: real text in known fonts, colours and positions (A4, y measured from the top).
const A4 = [595.28, 841.89]
const textDoc = await PDFDocument.create()
const helv = await textDoc.embedFont(StandardFonts.Helvetica)
const helvBold = await textDoc.embedFont(StandardFonts.HelveticaBold)
const times = await textDoc.embedFont(StandardFonts.TimesRoman)
const courier = await textDoc.embedFont(StandardFonts.Courier)
const p1 = textDoc.addPage(A4)
const top = (y) => A4[1] - y
p1.drawText('Quarterly Report', { x: 72, y: top(100), size: 24, font: helvBold, color: rgb(0, 0, 0) })
const para = ['The committee reviewed the budget for the next', 'quarter and agreed to extend the pilot programme', 'to three more regional offices before July.']
para.forEach((line, i) => p1.drawText(line, { x: 72, y: top(150 + i * 15), size: 12, font: times, color: rgb(0.1, 0.2, 0.6) }))
p1.drawRectangle({ x: 72, y: top(262), width: 300, height: 34, color: rgb(1, 0.95, 0.7) })
p1.drawText('Invoice total: 1,250.00', { x: 84, y: top(250), size: 14, font: helv, color: rgb(0, 0, 0) })
p1.drawText('CODE-42', { x: 72, y: top(320), size: 12, font: courier, color: rgb(0, 0, 0) })
const p2 = textDoc.addPage(A4)
p2.drawText('Second page text', { x: 72, y: top(100), size: 16, font: helv })
const textBytes = await textDoc.save()
writeFileSync(join(out, 'text.pdf'), textBytes)

// scan.pdf: page 1 of text.pdf as a 150 dpi picture, with no text layer.
const scanPng = join(out, 'scan-page.png')
execFileSync('gs', ['-q', '-dNOPAUSE', '-dBATCH', '-sDEVICE=pnggray', '-r150', '-dFirstPage=1', '-dLastPage=1', `-sOutputFile=${scanPng}`, join(out, 'text.pdf')])
const scanDoc = await PDFDocument.create()
const scanImg = await scanDoc.embedPng(readFileSync(scanPng))
scanDoc.addPage(A4).drawImage(scanImg, { x: 0, y: 0, width: A4[0], height: A4[1] })
writeFileSync(join(out, 'scan.pdf'), await scanDoc.save())
unlinkSync(scanPng)

// insert.pdf: two distinct pages to insert.
const insDoc = await PDFDocument.create()
const insFont = await insDoc.embedFont(StandardFonts.HelveticaBold)
for (const [label, size] of [['INSERTED A', [792, 612]], ['INSERTED B', [419.53, 595.28]]]) {
  const pg = insDoc.addPage(size)
  pg.drawRectangle({ x: 40, y: size[1] - 140, width: 100, height: 100, color: rgb(0, 0.7, 0.2) })
  pg.drawText(label, { x: 40, y: size[1] - 200, size: 28, font: insFont })
}
writeFileSync(join(out, 'insert.pdf'), await insDoc.save())

// A page with images drawn by the page itself (movable), text and a table made of lines.
const imgDoc = await PDFDocument.create()
const imgFont = await imgDoc.embedFont(StandardFonts.Helvetica)
const ip = imgDoc.addPage([595.28, 841.89])
const H = 841.89
ip.drawText('Report with images', { x: 60, y: H - 80, size: 20, font: imgFont })
const halves = await imgDoc.embedPng(makePng(200, 100, (x) => (x < 100 ? [176, 18, 143, 255] : [240, 140, 0, 255])))
ip.drawImage(halves, { x: 60, y: H - 120 - 100, width: 200, height: 100 }) // page space (60, 120)–(260, 220)
const square = await imgDoc.embedPng(makePng(80, 80, () => [15, 138, 60, 255]))
ip.drawImage(square, { x: 380, y: H - 360, width: 90, height: 90, rotate: degrees(30) })
// "Table": lines and text — not an object in the PDF.
for (let r = 0; r <= 3; r++) ip.drawLine({ start: { x: 60, y: H - 600 - r * 30 }, end: { x: 360, y: H - 600 - r * 30 }, thickness: 1 })
for (let c = 0; c <= 3; c++) ip.drawLine({ start: { x: 60 + c * 100, y: H - 600 }, end: { x: 60 + c * 100, y: H - 690 }, thickness: 1 })
ip.drawText('Item     Qty     Price', { x: 70, y: H - 620, size: 11, font: imgFont })
writeFileSync(join(out, 'images.pdf'), await imgDoc.save())

console.log('fixtures written to', out)

function makeSignaturePng(w, h) {
  const raw = Buffer.alloc((w * 4 + 1) * h)
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0 // filter: none
    for (let x = 0; x < w; x++) {
      const curve = h / 2 + Math.sin(x / 18) * (h / 4)
      const on = Math.abs(y - curve) < 4
      const i = y * (w * 4 + 1) + 1 + x * 4
      raw[i] = 20
      raw[i + 1] = 40
      raw[i + 2] = 200
      raw[i + 3] = on ? 255 : 0
    }
  }
  return encodePng(w, h, raw)
}

/** RGBA PNG from a pixel function. */
function makePng(w, h, pixel) {
  const raw = Buffer.alloc((w * 4 + 1) * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) raw.set(pixel(x, y), y * (w * 4 + 1) + 1 + x * 4)
  }
  return encodePng(w, h, raw)
}

function encodePng(w, h, raw) {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    return c >>> 0
  })
  const crc = (buf) => {
    let c = 0xffffffff
    for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4)
    len.writeUInt32BE(data.length)
    const td = Buffer.concat([Buffer.from(type), data])
    const c = Buffer.alloc(4)
    c.writeUInt32BE(crc(td))
    return Buffer.concat([len, td, c])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}
