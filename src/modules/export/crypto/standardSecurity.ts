import { md5 } from './md5'
import { rc4 } from './rc4'
import { aesCbcDecrypt, aesCbcEncrypt } from './aes'

/**
 * The PDF Standard security handler (ISO 32000-2 §7.6.4): password checks and
 * per-object decryption for revisions 2–6 (RC4 40/128-bit, AES-128, AES-256).
 */

export type CryptMethod = 'identity' | 'rc4' | 'aesv2' | 'aesv3'

export interface EncryptInfo {
  filter: string
  v: number
  r: number
  /** Key length in bits (V2/V3 RC4). */
  length: number
  o: Uint8Array
  u: Uint8Array
  oe?: Uint8Array
  ue?: Uint8Array
  p: number
  encryptMetadata: boolean
  /** Method for streams and strings (V4/V5 crypt filters). */
  stmF: CryptMethod
  strF: CryptMethod
  /** Key length in bytes given by the StdCF crypt filter (V4), if any. */
  cfLength?: number
  /** First element of the trailer /ID. */
  id0: Uint8Array
}

export interface Decryptor {
  /** Which password opened the file. */
  opened: 'user' | 'owner'
  permissions: number
  encryptMetadata: boolean
  decryptString(data: Uint8Array, num: number, gen: number): Uint8Array
  decryptStream(data: Uint8Array, num: number, gen: number): Uint8Array
}

export class UnsupportedEncryptionError extends Error {}

const PAD = new Uint8Array([
  0x28, 0xbf, 0x4e, 0x5e, 0x4e, 0x75, 0x8a, 0x41, 0x64, 0x00, 0x4e, 0x56, 0xff, 0xfa, 0x01, 0x08, 0x2e, 0x2e, 0x00, 0xb6, 0xd0, 0x68,
  0x3e, 0x80, 0x2f, 0x0c, 0xa9, 0xfe, 0x64, 0x53, 0x69, 0x7a,
])

const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let off = 0
  for (const p of parts) {
    out.set(p, off)
    off += p.length
  }
  return out
}

const equal = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i])

/** Revision 2–4 passwords are PDFDocEncoding; Latin-1 covers what people type. */
function padPassword(password: string): Uint8Array {
  const bytes = Uint8Array.from(Array.from(password).slice(0, 32), (c) => c.charCodeAt(0) & 0xff)
  return concat(bytes, PAD.subarray(0, 32 - bytes.length))
}

function keyLengthBytes(info: EncryptInfo): number {
  if (info.r === 2) return 5
  if (info.v >= 4 && info.cfLength) return info.cfLength > 32 ? info.cfLength / 8 : info.cfLength
  return Math.max(5, Math.min(16, (info.length || 40) / 8))
}

/** Algorithm 2: file key from a (padded) user password. */
function computeKey(info: EncryptInfo, padded: Uint8Array): Uint8Array {
  const n = keyLengthBytes(info)
  const p = new Uint8Array(4)
  new DataView(p.buffer).setInt32(0, info.p, true)
  const parts = [padded, info.o.subarray(0, 32), p, info.id0]
  if (info.r >= 4 && !info.encryptMetadata) parts.push(new Uint8Array([0xff, 0xff, 0xff, 0xff]))
  let h = md5(concat(...parts))
  if (info.r >= 3) for (let i = 0; i < 50; i++) h = md5(h.subarray(0, n))
  return h.slice(0, n)
}

const xorKey = (key: Uint8Array, v: number) => key.map((b) => b ^ v)

/** Algorithms 4/5 + 6: returns the key if `padded` is the user password. */
function checkUser(info: EncryptInfo, padded: Uint8Array): Uint8Array | null {
  const key = computeKey(info, padded)
  if (info.r === 2) return equal(rc4(key, PAD), info.u.subarray(0, 32)) ? key : null
  let x = rc4(key, md5(concat(PAD, info.id0)))
  for (let i = 1; i <= 19; i++) x = rc4(xorKey(key, i), x)
  return equal(x, info.u.subarray(0, 16)) ? key : null
}

/** Algorithm 7: recovers the padded user password from the owner password. */
function userFromOwner(info: EncryptInfo, owner: string): Uint8Array {
  const n = keyLengthBytes(info)
  let h = md5(padPassword(owner))
  if (info.r >= 3) for (let i = 0; i < 50; i++) h = md5(h)
  const key = h.subarray(0, n)
  if (info.r === 2) return rc4(key, info.o.subarray(0, 32))
  let x = info.o.subarray(0, 32) as Uint8Array
  for (let i = 19; i >= 0; i--) x = rc4(xorKey(key, i), x)
  return x
}

async function sha(name: 'SHA-256' | 'SHA-384' | 'SHA-512', data: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest(name, data as BufferSource))
}

/** Algorithm 2.A/2.B: the revision 5/6 password hash. */
async function hash56(r: number, password: Uint8Array, salt: Uint8Array, udata: Uint8Array): Promise<Uint8Array> {
  let k = await sha('SHA-256', concat(password, salt, udata))
  if (r === 5) return k
  for (let round = 0; ; round++) {
    const k1 = concat(password, k, udata)
    const repeated = new Uint8Array(k1.length * 64)
    for (let i = 0; i < 64; i++) repeated.set(k1, i * k1.length)
    const e = aesCbcEncrypt(k.subarray(0, 16), k.subarray(16, 32), repeated)
    let sum = 0
    for (let i = 0; i < 16; i++) sum += e[i]
    k = await sha(sum % 3 === 0 ? 'SHA-256' : sum % 3 === 1 ? 'SHA-384' : 'SHA-512', e)
    if (round >= 63 && e[e.length - 1] <= round - 31) break
  }
  return k.subarray(0, 32)
}

async function openRev56(info: EncryptInfo, password: string): Promise<{ key: Uint8Array; opened: 'user' | 'owner' } | null> {
  if (!info.oe || !info.ue) throw new UnsupportedEncryptionError('AES-256 encryption dictionary is incomplete')
  const pw = new TextEncoder().encode(password.normalize('NFKC')).subarray(0, 127)
  const u48 = info.u.subarray(0, 48)
  const zeroIv = new Uint8Array(16)
  if (equal(await hash56(info.r, pw, info.o.subarray(32, 40), u48), info.o.subarray(0, 32))) {
    const k = await hash56(info.r, pw, info.o.subarray(40, 48), u48)
    return { key: aesCbcDecrypt(k, zeroIv, info.oe.subarray(0, 32)), opened: 'owner' }
  }
  if (equal(await hash56(info.r, pw, info.u.subarray(32, 40), new Uint8Array(0)), info.u.subarray(0, 32))) {
    const k = await hash56(info.r, pw, info.u.subarray(40, 48), new Uint8Array(0))
    return { key: aesCbcDecrypt(k, zeroIv, info.ue.subarray(0, 32)), opened: 'user' }
  }
  return null
}

function stripPadding(data: Uint8Array): Uint8Array {
  const n = data[data.length - 1]
  if (n >= 1 && n <= 16 && n <= data.length && data.subarray(data.length - n).every((b) => b === n)) return data.subarray(0, data.length - n)
  return data
}

/**
 * Opens the handler with `password` (tried as user, then owner password; the
 * empty password opens files that only carry an owner password). Returns null
 * when the password is wrong.
 */
export async function openStandardSecurity(info: EncryptInfo, password: string): Promise<Decryptor | null> {
  if (info.filter !== 'Standard') throw new UnsupportedEncryptionError(`Security handler ${info.filter} is not supported`)
  if (![1, 2, 4, 5].includes(info.v) || info.r < 2 || info.r > 6) {
    throw new UnsupportedEncryptionError(`Encryption V${info.v} R${info.r} is not supported`)
  }

  let key: Uint8Array | null = null
  let opened: 'user' | 'owner' = 'user'
  if (info.r >= 5) {
    const r = await openRev56(info, password)
    if (r) ({ key, opened } = r)
  } else {
    key = checkUser(info, padPassword(password))
    if (!key) {
      key = checkUser(info, userFromOwner(info, password))
      opened = 'owner'
    }
  }
  if (!key) return null
  const fileKey = key

  const objectKey = (num: number, gen: number, aes: boolean) => {
    const extra = new Uint8Array([num & 0xff, (num >> 8) & 0xff, (num >> 16) & 0xff, gen & 0xff, (gen >> 8) & 0xff])
    const salt = aes ? new Uint8Array([0x73, 0x41, 0x6c, 0x54]) : new Uint8Array(0)
    return md5(concat(fileKey, extra, salt)).subarray(0, Math.min(fileKey.length + 5, 16))
  }

  const run = (method: CryptMethod, data: Uint8Array, num: number, gen: number): Uint8Array => {
    switch (method) {
      case 'identity':
        return data
      case 'rc4':
        return rc4(objectKey(num, gen, false), data)
      case 'aesv2':
      case 'aesv3': {
        if (data.length < 32) return new Uint8Array(0) // IV only (empty string) or malformed
        const k = method === 'aesv3' ? fileKey : objectKey(num, gen, true)
        return stripPadding(aesCbcDecrypt(k, data.subarray(0, 16), data.subarray(16)))
      }
    }
  }

  return {
    opened,
    permissions: info.p,
    encryptMetadata: info.encryptMetadata,
    decryptString: (data, num, gen) => run(info.strF, data, num, gen),
    decryptStream: (data, num, gen) => run(info.stmF, data, num, gen),
  }
}

/** Permission bits (ISO 32000 Table 22) that matter to an editor. */
export function describeRestrictions(p: number): string[] {
  const out: string[] = []
  if (!(p & (1 << 2))) out.push('printing')
  if (!(p & (1 << 3))) out.push('changing the document')
  if (!(p & (1 << 4))) out.push('copying text and images')
  if (!(p & (1 << 5))) out.push('adding comments')
  return out
}
