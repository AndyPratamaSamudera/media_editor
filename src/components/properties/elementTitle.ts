import type { EditorElement } from '../../types/elements'

/** Human name of an element, e.g. for the properties panel header. */
export function elementTitle(el: EditorElement): string {
  switch (el.type) {
    case 'text':
      return el.replaces ? 'Edited PDF text' : 'Text'
    case 'image':
      return el.origin ? 'PDF image' : el.area ? 'Moved area' : { image: 'Image', signature: 'Signature', stamp: 'Stamp' }[el.role]
    case 'shape':
      if (el.role === 'redaction') return 'Redaction'
      return el.role === 'whiteout' ? 'Whiteout' : el.role === 'text-cover' ? 'Text cover' : el.shape === 'ellipse' ? 'Ellipse' : 'Rectangle'
    case 'line':
      return el.arrowEnd || el.arrowStart ? 'Arrow' : 'Line'
    case 'ink':
      return el.highlighter ? 'Highlighter drawing' : 'Drawing'
    case 'markup':
      return { highlight: 'Highlight', underline: 'Underline', strikeout: 'Strikethrough' }[el.kind]
    case 'note':
      return 'Note'
  }
}
