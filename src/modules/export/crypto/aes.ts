/**
 * AES block cipher (FIPS-197) with CBC mode, 128- and 256-bit keys.
 * Synchronous and padding-agnostic on purpose: PDF files in the wild often
 * carry slightly wrong padding, which WebCrypto would reject outright.
 */

const SBOX = new Uint8Array(256)
const INV_SBOX = new Uint8Array(256)
;(() => {
  // Build the S-box from the multiplicative inverse in GF(2^8) and the affine map.
  let p = 1
  let q = 1
  do {
    p = p ^ ((p << 1) & 0xff) ^ (p & 0x80 ? 0x1b : 0)
    q ^= q << 1
    q ^= q << 2
    q ^= q << 4
    q &= 0xff
    if (q & 0x80) q ^= 0x09
    const x = q ^ rotl8(q, 1) ^ rotl8(q, 2) ^ rotl8(q, 3) ^ rotl8(q, 4) ^ 0x63
    SBOX[p] = x
    INV_SBOX[x] = p
  } while (p !== 1)
  SBOX[0] = 0x63
  INV_SBOX[0x63] = 0
})()

function rotl8(x: number, s: number) {
  return ((x << s) | (x >> (8 - s))) & 0xff
}

function xtime(x: number) {
  return ((x << 1) ^ (x & 0x80 ? 0x1b : 0)) & 0xff
}

function mul(a: number, b: number) {
  let r = 0
  while (b) {
    if (b & 1) r ^= a
    a = xtime(a)
    b >>= 1
  }
  return r
}

/** Expanded round keys: (rounds + 1) × 16 bytes. */
function expandKey(key: Uint8Array): { w: Uint8Array; rounds: number } {
  const nk = key.length / 4
  if (nk !== 4 && nk !== 6 && nk !== 8) throw new Error('AES key must be 16, 24 or 32 bytes')
  const rounds = nk + 6
  const w = new Uint8Array(16 * (rounds + 1))
  w.set(key)
  let rcon = 1
  for (let i = nk; i < 4 * (rounds + 1); i++) {
    let t0 = w[(i - 1) * 4]
    let t1 = w[(i - 1) * 4 + 1]
    let t2 = w[(i - 1) * 4 + 2]
    let t3 = w[(i - 1) * 4 + 3]
    if (i % nk === 0) {
      const tmp = t0
      t0 = SBOX[t1] ^ rcon
      t1 = SBOX[t2]
      t2 = SBOX[t3]
      t3 = SBOX[tmp]
      rcon = xtime(rcon)
    } else if (nk > 6 && i % nk === 4) {
      t0 = SBOX[t0]
      t1 = SBOX[t1]
      t2 = SBOX[t2]
      t3 = SBOX[t3]
    }
    w[i * 4] = w[(i - nk) * 4] ^ t0
    w[i * 4 + 1] = w[(i - nk) * 4 + 1] ^ t1
    w[i * 4 + 2] = w[(i - nk) * 4 + 2] ^ t2
    w[i * 4 + 3] = w[(i - nk) * 4 + 3] ^ t3
  }
  return { w, rounds }
}

function addRoundKey(s: Uint8Array, w: Uint8Array, round: number) {
  for (let i = 0; i < 16; i++) s[i] ^= w[round * 16 + i]
}

function encryptBlock(s: Uint8Array, w: Uint8Array, rounds: number) {
  addRoundKey(s, w, 0)
  for (let r = 1; r <= rounds; r++) {
    for (let i = 0; i < 16; i++) s[i] = SBOX[s[i]]
    // ShiftRows (state is column-major: byte i = row i%4, column i>>2).
    let t = s[1]
    s[1] = s[5]
    s[5] = s[9]
    s[9] = s[13]
    s[13] = t
    t = s[2]
    s[2] = s[10]
    s[10] = t
    t = s[6]
    s[6] = s[14]
    s[14] = t
    t = s[15]
    s[15] = s[11]
    s[11] = s[7]
    s[7] = s[3]
    s[3] = t
    if (r !== rounds) {
      for (let c = 0; c < 4; c++) {
        const a0 = s[c * 4]
        const a1 = s[c * 4 + 1]
        const a2 = s[c * 4 + 2]
        const a3 = s[c * 4 + 3]
        s[c * 4] = xtime(a0) ^ xtime(a1) ^ a1 ^ a2 ^ a3
        s[c * 4 + 1] = a0 ^ xtime(a1) ^ xtime(a2) ^ a2 ^ a3
        s[c * 4 + 2] = a0 ^ a1 ^ xtime(a2) ^ xtime(a3) ^ a3
        s[c * 4 + 3] = xtime(a0) ^ a0 ^ a1 ^ a2 ^ xtime(a3)
      }
    }
    addRoundKey(s, w, r)
  }
}

function decryptBlock(s: Uint8Array, w: Uint8Array, rounds: number) {
  addRoundKey(s, w, rounds)
  for (let r = rounds - 1; r >= 0; r--) {
    // InvShiftRows
    let t = s[13]
    s[13] = s[9]
    s[9] = s[5]
    s[5] = s[1]
    s[1] = t
    t = s[2]
    s[2] = s[10]
    s[10] = t
    t = s[6]
    s[6] = s[14]
    s[14] = t
    t = s[3]
    s[3] = s[7]
    s[7] = s[11]
    s[11] = s[15]
    s[15] = t
    for (let i = 0; i < 16; i++) s[i] = INV_SBOX[s[i]]
    addRoundKey(s, w, r)
    if (r !== 0) {
      for (let c = 0; c < 4; c++) {
        const a0 = s[c * 4]
        const a1 = s[c * 4 + 1]
        const a2 = s[c * 4 + 2]
        const a3 = s[c * 4 + 3]
        s[c * 4] = mul(a0, 14) ^ mul(a1, 11) ^ mul(a2, 13) ^ mul(a3, 9)
        s[c * 4 + 1] = mul(a0, 9) ^ mul(a1, 14) ^ mul(a2, 11) ^ mul(a3, 13)
        s[c * 4 + 2] = mul(a0, 13) ^ mul(a1, 9) ^ mul(a2, 14) ^ mul(a3, 11)
        s[c * 4 + 3] = mul(a0, 11) ^ mul(a1, 13) ^ mul(a2, 9) ^ mul(a3, 14)
      }
    }
  }
}

/** CBC encryption without padding (data length must be a multiple of 16). */
export function aesCbcEncrypt(key: Uint8Array, iv: Uint8Array, data: Uint8Array): Uint8Array {
  if (data.length % 16) throw new Error('AES-CBC data must be a multiple of 16 bytes')
  const { w, rounds } = expandKey(key)
  const out = new Uint8Array(data.length)
  const block = new Uint8Array(16)
  let prev = iv
  for (let off = 0; off < data.length; off += 16) {
    for (let i = 0; i < 16; i++) block[i] = data[off + i] ^ prev[i]
    encryptBlock(block, w, rounds)
    out.set(block, off)
    prev = out.subarray(off, off + 16)
  }
  return out
}

/** CBC decryption without removing padding. A trailing partial block is ignored. */
export function aesCbcDecrypt(key: Uint8Array, iv: Uint8Array, data: Uint8Array): Uint8Array {
  const { w, rounds } = expandKey(key)
  const n = data.length - (data.length % 16)
  const out = new Uint8Array(n)
  const block = new Uint8Array(16)
  let prev = iv
  for (let off = 0; off < n; off += 16) {
    block.set(data.subarray(off, off + 16))
    decryptBlock(block, w, rounds)
    for (let i = 0; i < 16; i++) out[off + i] = block[i] ^ prev[i]
    prev = data.subarray(off, off + 16)
  }
  return out
}

