import { MAX_FILE_SIZE_BYTES } from '../../config'
import { formatBytes } from '../../utils/format'

export type FileValidationResult = { ok: true } | { ok: false; message: string }

/** Checks name / size before reading the file. */
export function validatePdfFileMeta(file: { name: string; size: number; type: string }): FileValidationResult {
  const looksLikePdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name)
  if (!looksLikePdf) {
    return { ok: false, message: `"${file.name}" is not a PDF. Please choose a file ending in .pdf.` }
  }
  if (file.size === 0) {
    return { ok: false, message: `"${file.name}" is empty.` }
  }
  if (file.size > MAX_FILE_SIZE_BYTES) {
    return {
      ok: false,
      message: `"${file.name}" is ${formatBytes(file.size)}. The limit is ${formatBytes(MAX_FILE_SIZE_BYTES)}, because documents are processed in your browser's memory.`,
    }
  }
  return { ok: true }
}

/**
 * Checks the file signature. The PDF spec allows the "%PDF-" header anywhere
 * in the first 1024 bytes (some producers prepend junk), so we scan that range.
 */
export function hasPdfSignature(bytes: Uint8Array): boolean {
  const limit = Math.min(bytes.length - 5, 1024)
  for (let i = 0; i <= limit; i++) {
    if (
      bytes[i] === 0x25 && // %
      bytes[i + 1] === 0x50 && // P
      bytes[i + 2] === 0x44 && // D
      bytes[i + 3] === 0x46 && // F
      bytes[i + 4] === 0x2d // -
    ) {
      return true
    }
  }
  return false
}
