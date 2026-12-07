import { create } from 'zustand'
import type { MarkKind } from '../modules/signature/signatureLibrary'

/** Which insert dialog is open: signature, stamp, or none. */
export const useMarkDialog = create<{ kind: MarkKind | null }>(() => ({ kind: null }))

export const openMarkDialog = (kind: MarkKind) => useMarkDialog.setState({ kind })
export const closeMarkDialog = () => useMarkDialog.setState({ kind: null })
