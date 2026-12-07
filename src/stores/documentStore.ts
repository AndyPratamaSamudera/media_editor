import { create } from 'zustand'
import type { DocumentMeta } from '../types/pdf'
import type { PdfLoadErrorCode } from '../modules/pdf-renderer/errors'

export type DocumentStatus = 'idle' | 'loading' | 'password' | 'ready' | 'error'

export interface DocumentError {
  code: PdfLoadErrorCode | 'not-pdf' | 'read-failed'
  message: string
}

interface DocumentState {
  status: DocumentStatus
  /** 0..1 while parsing, null if unknown. */
  progress: number | null
  meta: DocumentMeta | null
  error: DocumentError | null
  /** Set when a password attempt was wrong, shown inside the password dialog. */
  passwordError: string | null
  /** Bumped on every successfully opened document; lets views reset cleanly. */
  sessionId: number
}

export const useDocumentStore = create<DocumentState>(() => ({
  status: 'idle',
  progress: null,
  meta: null,
  error: null,
  passwordError: null,
  sessionId: 0,
}))
