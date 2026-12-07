import { create } from 'zustand'

/**
 * Signatures and stamps created in this editing session, offered for reuse.
 * Memory only: cleared when the document is closed, never stored or sent.
 */
export type MarkKind = 'signature' | 'stamp'

export interface LibraryItem {
  assetId: string
  kind: MarkKind
}

export const useSignatureLibrary = create<{ items: LibraryItem[] }>(() => ({ items: [] }))

export const signatureLibrary = {
  add(item: LibraryItem) {
    useSignatureLibrary.setState((s) => ({ items: [item, ...s.items.filter((i) => i.assetId !== item.assetId)] }))
  },
  remove(assetId: string) {
    useSignatureLibrary.setState((s) => ({ items: s.items.filter((i) => i.assetId !== assetId) }))
  },
  clear() {
    useSignatureLibrary.setState({ items: [] })
  },
}
