import { multiply, IDENTITY, type Matrix } from '../pdf-renderer/coordinates'

/**
 * A minimal reader for PDF page content streams (ISO 32000 §7.8.2, §8.4):
 * enough to find every XObject draw (`/Name Do`) with the transformation in
 * effect, and to cut chosen draws out while leaving every other byte as it
 * was. Strings, hex strings, arrays, dictionaries, comments and inline images
 * are skipped correctly, so their contents are never mistaken for operators.
 */

export interface Operation {
  op: string
  /** Raw operand tokens (numbers, names with their slash, strings, brackets…). */
  operands: string[]
  /** Byte span of the operation, operands included: [start, end). */
  start: number
  end: number
}

const WS = new Set([0x00, 0x09, 0x0a, 0x0c, 0x0d, 0x20])
const DELIM = new Set([0x28, 0x29, 0x3c, 0x3e, 0x5b, 0x5d, 0x7b, 0x7d, 0x2f, 0x25])
const isRegular = (c: number) => !WS.has(c) && !DELIM.has(c)
const KEYWORDS = new Set(['true', 'false', 'null'])
const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)$/

export function parseContent(bytes: Uint8Array): Operation[] {
  const n = bytes.length
  const ops: Operation[] = []
  let operands: string[] = []
  let opStart = -1
  let depth = 0 // inside [ ] or << >>
  let i = 0
  const text = (a: number, b: number) => {
    let s = ''
    for (let k = a; k < b; k++) s += String.fromCharCode(bytes[k])
    return s
  }
  const operand = (start: number, end: number) => {
    if (opStart < 0) opStart = start
    operands.push(text(start, end))
  }

  while (i < n) {
    const c = bytes[i]
    if (WS.has(c)) {
      i++
      continue
    }
    if (c === 0x25) {
      // % comment to end of line
      while (i < n && bytes[i] !== 0x0a && bytes[i] !== 0x0d) i++
      continue
    }
    const start = i
    if (c === 0x28) {
      // ( literal string ), balanced parentheses, backslash escapes
      let level = 0
      for (; i < n; i++) {
        const b = bytes[i]
        if (b === 0x5c) i++
        else if (b === 0x28) level++
        else if (b === 0x29 && --level === 0) {
          i++
          break
        }
      }
      operand(start, i)
      continue
    }
    if (c === 0x3c) {
      if (bytes[i + 1] === 0x3c) {
        depth++
        i += 2
      } else {
        while (i < n && bytes[i] !== 0x3e) i++
        i++
      }
      operand(start, i)
      continue
    }
    if (c === 0x3e) {
      // ">>" closes a dictionary
      i += bytes[i + 1] === 0x3e ? 2 : 1
      depth = Math.max(0, depth - 1)
      operand(start, i)
      continue
    }
    if (c === 0x5b || c === 0x5d || c === 0x7b || c === 0x7d) {
      if (c === 0x5b) depth++
      if (c === 0x5d) depth = Math.max(0, depth - 1)
      i++
      operand(start, i)
      continue
    }
    if (c === 0x2f) {
      i++
      while (i < n && isRegular(bytes[i])) i++
      operand(start, i)
      continue
    }
    while (i < n && isRegular(bytes[i])) i++
    if (i === start) {
      i++ // stray delimiter
      continue
    }
    const word = text(start, i)
    if (NUMBER.test(word) || KEYWORDS.has(word) || depth > 0) {
      operand(start, i)
      continue
    }
    if (word === 'BI') {
      // Inline image: BI <key value>* ID <one white-space> <data> EI
      const begin = opStart < 0 ? start : opStart
      const id = findKeyword(bytes, i, 'ID')
      const dataStart = id < 0 ? n : id + 3
      const ei = findInlineImageEnd(bytes, dataStart)
      i = ei < 0 ? n : ei + 2
      ops.push({ op: 'BI', operands: [], start: begin, end: i })
      operands = []
      opStart = -1
      continue
    }
    ops.push({ op: word, operands, start: opStart < 0 ? start : opStart, end: i })
    operands = []
    opStart = -1
  }
  return ops
}

function findKeyword(bytes: Uint8Array, from: number, kw: string): number {
  const a = kw.charCodeAt(0)
  const b = kw.charCodeAt(1)
  for (let i = from; i < bytes.length - 1; i++) {
    if (bytes[i] === a && bytes[i + 1] === b && (i === 0 || WS.has(bytes[i - 1])) && (i + 2 >= bytes.length || !isRegular(bytes[i + 2]))) return i
  }
  return -1
}

/** "EI" preceded by white space and followed by white space or the end. */
function findInlineImageEnd(bytes: Uint8Array, from: number): number {
  for (let i = from; i < bytes.length - 1; i++) {
    if (bytes[i] === 0x45 && bytes[i + 1] === 0x49 && WS.has(bytes[i - 1]) && (i + 2 >= bytes.length || WS.has(bytes[i + 2]))) return i
  }
  return -1
}

export interface XObjectDraw {
  /** Ordinal of this `Do` among all `Do` operations of the content (0-based). */
  drawIndex: number
  /** Resource name without the slash. */
  name: string
  /** Current transformation matrix at the draw (PDF user space; images fill its unit square). */
  ctm: Matrix
}

/** Every `Do` with the transformation in effect, following q / Q / cm. */
export function findDraws(ops: Operation[]): XObjectDraw[] {
  const draws: XObjectDraw[] = []
  const stack: Matrix[] = []
  let ctm: Matrix = IDENTITY
  let count = 0
  for (const o of ops) {
    if (o.op === 'q') stack.push(ctm)
    else if (o.op === 'Q') ctm = stack.pop() ?? IDENTITY
    else if (o.op === 'cm' && o.operands.length === 6) {
      const m = o.operands.map(Number) as unknown as Matrix
      if (m.every(Number.isFinite)) ctm = multiply(ctm, m)
    } else if (o.op === 'Do') {
      const name = o.operands.at(-1) ?? ''
      draws.push({ drawIndex: count++, name: decodeName(name), ctm })
    }
  }
  return draws
}

/** "/Im#201" → "Im 1" */
function decodeName(raw: string): string {
  return raw.replace(/^\//, '').replace(/#([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
}

/** The content with the given draws cut out; all other bytes are kept as they were. */
export function removeDraws(bytes: Uint8Array, ops: Operation[], drawIndices: Iterable<number>): Uint8Array {
  const remove = new Set(drawIndices)
  if (!remove.size) return bytes
  const spans: [number, number][] = []
  let count = 0
  for (const o of ops) {
    if (o.op !== 'Do') continue
    if (remove.has(count)) spans.push([o.start, o.end])
    count++
  }
  if (!spans.length) return bytes
  const out = new Uint8Array(bytes.length)
  let w = 0
  let r = 0
  for (const [a, b] of spans) {
    out.set(bytes.subarray(r, a), w)
    w += a - r
    out[w++] = 0x20 // keep neighbouring tokens apart
    r = b
  }
  out.set(bytes.subarray(r), w)
  w += bytes.length - r
  return out.subarray(0, w)
}
