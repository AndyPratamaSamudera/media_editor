import {
  PDFArray,
  PDFDict,
  PDFName,
  PDFNull,
  PDFNumber,
  PDFPageLeaf,
  PDFPageTree,
  PDFRef,
  PDFStream,
  type PDFContext,
  type PDFDocument,
  type PDFObject,
} from 'pdf-lib'

/**
 * Low-level page-tree surgery for the export: the output gets a fresh, flat
 * page tree in the user's order. Everything that is no longer reachable from
 * it — deleted pages, their content, form fields, replaced content streams —
 * is removed from the file, not just unlinked.
 */

const N = (s: string) => PDFName.of(s)
const INHERITABLE = ['Resources', 'MediaBox', 'CropBox', 'Rotate'] as const

/** Copies inherited attributes onto the page so it can be moved to another tree node. */
export function materializeInherited(leaf: PDFPageLeaf) {
  for (const key of INHERITABLE) {
    if (leaf.get(N(key)) !== undefined) continue
    const value = leaf.getInheritableAttribute(N(key))
    if (value !== undefined) leaf.set(N(key), value)
  }
  if (leaf.get(N('Resources')) === undefined) leaf.set(N('Resources'), leaf.context.obj({}))
  if (leaf.get(N('MediaBox')) === undefined) leaf.set(N('MediaBox'), leaf.context.obj([0, 0, 612, 792]))
}

/** Page dicts of the main document in page order (with materialised attributes). */
export function pageLeaves(doc: PDFDocument): { ref: PDFRef; leaf: PDFPageLeaf }[] {
  return doc.getPages().map((p) => {
    materializeInherited(p.node)
    return { ref: p.ref, leaf: p.node }
  })
}

/**
 * A second page object showing the same content: content streams and
 * resources are shared (legal and compact), annotations are copied. Form
 * widgets and popups are not copied: a field cannot appear twice with
 * independent values.
 */
export function duplicatePage(context: PDFContext, leaf: PDFPageLeaf): PDFRef {
  const copy = leaf.clone(context)
  const ref = context.register(copy)
  const annots = leaf.lookup(N('Annots'))
  if (annots instanceof PDFArray) {
    const copied: PDFObject[] = []
    for (let i = 0; i < annots.size(); i++) {
      const a = annots.lookup(i)
      if (!(a instanceof PDFDict)) continue
      const subtype = a.lookup(N('Subtype'))
      if (subtype === N('Widget') || subtype === N('Popup')) continue
      const c = a.clone(context)
      c.delete(N('Popup'))
      c.delete(N('StructParent'))
      c.set(N('P'), ref)
      copied.push(context.register(c))
    }
    copy.set(N('Annots'), context.obj(copied))
  }
  // Tag structure points at the original page; the copy is untagged.
  copy.delete(N('StructParents'))
  return ref
}

/** Replaces the document's page tree with a flat one holding `pages` in order. */
export function setPageTree(doc: PDFDocument, pages: { ref: PDFRef; rotation: number }[]): PDFRef {
  const context = doc.context
  const tree = PDFPageTree.withContext(context)
  const treeRef = context.register(tree)
  const kids = pages.map((p) => p.ref)
  tree.set(N('Kids'), context.obj(kids))
  tree.set(N('Count'), PDFNumber.of(kids.length))
  for (const p of pages) {
    const leaf = context.lookup(p.ref) as PDFPageLeaf
    leaf.set(N('Parent'), treeRef)
    leaf.set(N('Rotate'), PDFNumber.of(p.rotation))
    // Annotations must point back at the page that holds them.
    const annots = leaf.lookup(N('Annots'))
    if (annots instanceof PDFArray) {
      for (let i = 0; i < annots.size(); i++) {
        const a = annots.lookup(i)
        if (a instanceof PDFDict && a.get(N('P')) !== undefined) a.set(N('P'), p.ref)
      }
    }
  }
  doc.catalog.set(N('Pages'), treeRef)
  return treeRef
}

function isPageNode(obj: PDFObject | undefined): boolean {
  if (obj instanceof PDFPageLeaf || obj instanceof PDFPageTree) return true
  if (!(obj instanceof PDFDict)) return false
  const type = obj.get(N('Type'))
  return type === N('Page') || type === N('Pages')
}

function replaceRefs(obj: PDFObject, dead: Set<PDFRef>): PDFObject {
  if (obj instanceof PDFRef) return dead.has(obj) ? PDFNull : obj
  if (obj instanceof PDFArray) {
    for (let i = 0; i < obj.size(); i++) obj.set(i, replaceRefs(obj.get(i), dead))
  } else if (obj instanceof PDFDict) {
    for (const [k, v] of obj.entries()) obj.set(k, replaceRefs(v, dead))
  } else if (obj instanceof PDFStream) {
    replaceRefs(obj.dict, dead)
  }
  return obj
}

/**
 * Cuts every reference to a page (or old page-tree node) that is not part of
 * the output: links, bookmarks and named destinations to deleted pages would
 * otherwise keep those pages — with their content — inside the file.
 */
export function pruneForeignPageRefs(context: PDFContext, keep: Set<PDFRef>, treeRef: PDFRef) {
  const dead = new Set<PDFRef>()
  for (const [ref, obj] of context.enumerateIndirectObjects()) {
    if (ref !== treeRef && !keep.has(ref) && isPageNode(obj)) dead.add(ref)
  }
  if (!dead.size) return
  for (const [, obj] of context.enumerateIndirectObjects()) replaceRefs(obj, dead)
}

/** Removes form fields whose widgets are no longer on any output page. */
export function pruneFormFields(doc: PDFDocument, pages: PDFRef[]) {
  const context = doc.context
  const acroForm = doc.catalog.lookup(N('AcroForm'))
  if (!(acroForm instanceof PDFDict)) return
  const fields = acroForm.lookup(N('Fields'))
  if (!(fields instanceof PDFArray)) return

  const onPage = new Set<PDFRef>()
  for (const ref of pages) {
    const annots = (context.lookup(ref) as PDFPageLeaf).lookup(N('Annots'))
    if (annots instanceof PDFArray) for (const a of annots.asArray()) if (a instanceof PDFRef) onPage.add(a)
  }

  /** Returns whether the field (or one of its kids) still has a widget on a page. */
  const visit = (ref: PDFObject, depth: number): boolean => {
    if (!(ref instanceof PDFRef) || depth > 32) return false
    const field = context.lookup(ref)
    if (!(field instanceof PDFDict)) return false
    const kids = field.lookup(N('Kids'))
    if (kids instanceof PDFArray && kids.size() > 0) {
      const kept = kids.asArray().filter((k) => visit(k, depth + 1))
      field.set(N('Kids'), context.obj(kept))
      return kept.length > 0
    }
    // A terminal field: either a merged field/widget or one without widgets.
    return field.lookup(N('Subtype')) === N('Widget') ? onPage.has(ref) : false
  }
  acroForm.set(N('Fields'), context.obj(fields.asArray().filter((f) => visit(f, 0))))
}

/** Deletes every indirect object not reachable from the trailer. Returns how many were removed. */
export function collectGarbage(context: PDFContext): number {
  const seen = new Set<PDFRef>()
  const stack: (PDFObject | undefined)[] = [context.trailerInfo.Root, context.trailerInfo.Info]
  while (stack.length) {
    const obj = stack.pop()
    if (obj === undefined) continue
    if (obj instanceof PDFRef) {
      if (seen.has(obj)) continue
      seen.add(obj)
      stack.push(context.lookup(obj))
    } else if (obj instanceof PDFDict) {
      for (const [, v] of obj.entries()) stack.push(v)
    } else if (obj instanceof PDFArray) {
      for (let i = 0; i < obj.size(); i++) stack.push(obj.get(i))
    } else if (obj instanceof PDFStream) {
      stack.push(obj.dict)
    }
  }
  let removed = 0
  for (const [ref] of context.enumerateIndirectObjects()) {
    if (!seen.has(ref)) {
      context.delete(ref)
      removed++
    }
  }
  return removed
}

/**
 * Removes the tagged-PDF structure tree. Used when redacting: the structure
 * tree can carry the text of redacted content as /ActualText or /Alt.
 */
export function removeStructureTree(doc: PDFDocument, pages: PDFRef[]) {
  doc.catalog.delete(N('StructTreeRoot'))
  doc.catalog.delete(N('MarkInfo'))
  for (const ref of pages) {
    const leaf = doc.context.lookup(ref) as PDFPageLeaf
    leaf.delete(N('StructParents'))
    const annots = leaf.lookup(N('Annots'))
    if (annots instanceof PDFArray) for (const a of annots.asArray()) {
      const d = doc.context.lookup(a)
      if (d instanceof PDFDict) d.delete(N('StructParent'))
    }
  }
}

/** True if the document carries a filled-in digital signature (editing invalidates it). */
export function hasDigitalSignature(doc: PDFDocument): boolean {
  const acroForm = doc.catalog.lookup(N('AcroForm'))
  if (!(acroForm instanceof PDFDict)) return false
  const sigFlags = acroForm.lookup(N('SigFlags'))
  if (sigFlags instanceof PDFNumber && sigFlags.asNumber() & 1) return true
  const fields = acroForm.lookup(N('Fields'))
  if (!(fields instanceof PDFArray)) return false
  const stack = fields.asArray().slice()
  let guard = 0
  while (stack.length && guard++ < 10000) {
    const f = doc.context.lookup(stack.pop()!)
    if (!(f instanceof PDFDict)) continue
    if (f.lookup(N('FT')) === N('Sig') && f.get(N('V')) !== undefined) return true
    const kids = f.lookup(N('Kids'))
    if (kids instanceof PDFArray) stack.push(...kids.asArray())
  }
  return false
}
