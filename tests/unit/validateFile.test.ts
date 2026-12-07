import { describe, expect, it } from 'vitest'
import { hasPdfSignature, validatePdfFileMeta } from '../../src/modules/upload/validateFile'
import { MAX_FILE_SIZE_BYTES } from '../../src/config'

const enc = (s: string) => new TextEncoder().encode(s)

describe('validatePdfFileMeta', () => {
  it('accepts PDFs by MIME type or extension', () => {
    expect(validatePdfFileMeta({ name: 'a.pdf', size: 10, type: '' }).ok).toBe(true)
    expect(validatePdfFileMeta({ name: 'scan', size: 10, type: 'application/pdf' }).ok).toBe(true)
    expect(validatePdfFileMeta({ name: 'A.PDF', size: 10, type: '' }).ok).toBe(true)
  })
  it('rejects other files, empty files and oversized files', () => {
    expect(validatePdfFileMeta({ name: 'a.docx', size: 10, type: 'application/msword' }).ok).toBe(false)
    expect(validatePdfFileMeta({ name: 'a.pdf', size: 0, type: '' }).ok).toBe(false)
    expect(validatePdfFileMeta({ name: 'a.pdf', size: MAX_FILE_SIZE_BYTES + 1, type: '' }).ok).toBe(false)
  })
})

describe('hasPdfSignature', () => {
  it('finds the header at the start or after leading junk', () => {
    expect(hasPdfSignature(enc('%PDF-1.7\n...'))).toBe(true)
    expect(hasPdfSignature(enc('\xEF\xBB\xBFjunk%PDF-1.4'))).toBe(true)
  })
  it('rejects non-PDF content', () => {
    expect(hasPdfSignature(enc('PK\x03\x04 zip file'))).toBe(false)
    expect(hasPdfSignature(enc('<html>%PD'))).toBe(false)
    expect(hasPdfSignature(new Uint8Array())).toBe(false)
    expect(hasPdfSignature(enc(' '.repeat(2000) + '%PDF-1.4'))).toBe(false)
  })
})
