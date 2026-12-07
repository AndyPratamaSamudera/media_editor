// Kept free of pdf.js imports so it can be used before pdf.js is loaded.
export type PdfLoadErrorCode =
  | 'password-required'
  | 'password-incorrect'
  | 'invalid'
  | 'unsupported-encryption'
  | 'out-of-memory'
  | 'cancelled'
  | 'unknown'

export class PdfLoadError extends Error {
  readonly code: PdfLoadErrorCode
  constructor(code: PdfLoadErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options)
    this.code = code
    this.name = 'PdfLoadError'
  }
}
