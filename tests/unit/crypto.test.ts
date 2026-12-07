import { describe, expect, it } from 'vitest'
import { createCipheriv, createHash, randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PDFDict, PDFName, PDFRawStream, decodePDFRawStream, type PDFDocument } from 'pdf-lib'
import { md5 } from '../../src/modules/export/crypto/md5'
import { rc4 } from '../../src/modules/export/crypto/rc4'
import { aesCbcDecrypt, aesCbcEncrypt } from '../../src/modules/export/crypto/aes'
import { describeRestrictions } from '../../src/modules/export/crypto/standardSecurity'
import { loadSource, SourceLoadError } from '../../src/modules/export/loadSource'

const FIX = join(import.meta.dirname, '../fixtures')
const u8 = (b: Buffer) => new Uint8Array(b)

describe('crypto primitives', () => {
  it('md5 matches node for many lengths', () => {
    for (const len of [0, 1, 55, 56, 63, 64, 65, 119, 120, 1000]) {
      const data = u8(randomBytes(len))
      expect(Buffer.from(md5(data)).toString('hex')).toBe(createHash('md5').update(data).digest('hex'))
    }
  })

  it('rc4 matches the RFC 6229 test vector', () => {
    const key = new Uint8Array([1, 2, 3, 4, 5])
    const ks = rc4(key, new Uint8Array(16))
    expect(Buffer.from(ks).toString('hex')).toBe('b2396305f03dc027ccc3524a0a1118a8')
  })

  it.each([16, 32])('AES-%i CBC encrypt/decrypt match node', (keyLen) => {
    const key = u8(randomBytes(keyLen))
    const iv = u8(randomBytes(16))
    const data = u8(randomBytes(160))
    const c = createCipheriv(keyLen === 16 ? 'aes-128-cbc' : 'aes-256-cbc', key, iv).setAutoPadding(false)
    const expected = u8(Buffer.concat([c.update(data), c.final()]))
    expect(aesCbcEncrypt(key, iv, data)).toEqual(expected)
    expect(aesCbcDecrypt(key, iv, expected)).toEqual(data)
  })

  it('names restricted permissions', () => {
    expect(describeRestrictions(-1)).toEqual([])
    expect(describeRestrictions(-3904)).toContain('changing the document')
  })
})

function pageText(doc: PDFDocument): string {
  const contents = doc.getPage(0).node.Contents()
  const stream = contents instanceof PDFRawStream ? contents : doc.context.lookup((contents as unknown as { get(i: number): never }).get(0))
  return new TextDecoder('latin1').decode(decodePDFRawStream(stream as PDFRawStream).decode())
}

describe('loading encrypted PDFs for export', async () => {
  const plain = await loadSource(new Uint8Array(readFileSync(join(FIX, 'text.pdf'))))
  const expected = pageText(plain.doc)

  it('loads unencrypted files without decryption', () => {
    expect(plain.encryption).toBeNull()
    expect(expected).toMatch(/Tj|TJ/)
  })

  const variants = ['rc4-40', 'rc4-128', 'aes-128', 'aes-256-r5', 'aes-256']
  it.each(variants)('%s: user and owner passwords decrypt content and strings', async (name) => {
    const bytes = new Uint8Array(readFileSync(join(FIX, 'crypto', `${name}.pdf`)))
    for (const [password, opened] of [['user', 'user'], ['owner', 'owner']] as const) {
      const { doc, encryption } = await loadSource(bytes, password)
      expect(encryption?.opened).toBe(opened)
      expect(pageText(doc)).toBe(expected)
      expect(doc.getTitle()).toBe('Encrypted title é')
      expect(doc.context.trailerInfo.Encrypt).toBeUndefined()
    }
    await expect(loadSource(bytes, 'wrong')).rejects.toMatchObject({ code: 'wrong-password' })
  })

  it.each(['aes-256-owner-only', 'rc4-128-owner-only'])('%s opens with the empty password and reports restrictions', async (name) => {
    const { doc, encryption } = await loadSource(new Uint8Array(readFileSync(join(FIX, 'crypto', `${name}.pdf`))))
    expect(pageText(doc)).toBe(expected)
    expect(describeRestrictions(encryption!.permissions)).toContain('changing the document')
  })

  it('decrypts object streams (Ghostscript RC4-128 file)', async () => {
    const { doc } = await loadSource(new Uint8Array(readFileSync(join(FIX, 'encrypted.pdf'))), 'secret')
    expect(doc.getPageCount()).toBe(6)
    const page = doc.getPage(0).node
    expect(page.lookup(PDFName.of('Resources'))).toBeInstanceOf(PDFDict)
    expect(pageText(doc)).toContain('Page 1')
  })

  it('reports a wrong password with a typed error', async () => {
    const err = await loadSource(new Uint8Array(readFileSync(join(FIX, 'encrypted.pdf'))), 'nope').catch((e) => e)
    expect(err).toBeInstanceOf(SourceLoadError)
  })
})
