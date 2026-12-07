import { useEditorStore } from './editorStore'
import { displayPages } from '../modules/pdf-renderer/documentRegistry'
import type { DisplayPage, PageRef } from '../types/pages'

/**
 * Display pages derived from the page list. Cached per page-list array, so
 * every consumer of the same state gets the same (referentially stable) array.
 */
const cache = new WeakMap<PageRef[], DisplayPage[]>()

function derive(refs: PageRef[]): DisplayPage[] {
  let pages = cache.get(refs)
  if (!pages) cache.set(refs, (pages = displayPages(refs)))
  return pages
}

export function useDisplayPages(): DisplayPage[] {
  return derive(useEditorStore((s) => s.pages))
}

export function getDisplayPages(): DisplayPage[] {
  return derive(useEditorStore.getState().pages)
}

export function getDisplayPage(pageId: string): DisplayPage | undefined {
  return getDisplayPages().find((p) => p.ref.id === pageId)
}

export function pageIdAt(index: number): string | undefined {
  return useEditorStore.getState().pages[index]?.id
}

export function pageIndexOf(pageId: string): number {
  return useEditorStore.getState().pages.findIndex((p) => p.id === pageId)
}
