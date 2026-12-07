import {
  BoxSelect,
  Eraser,
  EyeOff,
  FileStack,
  Highlighter,
  ImagePlus,
  MousePointer2,
  PenLine,
  Pencil,
  Shapes,
  Stamp,
  StickyNote,
  TextCursorInput,
  Type,
  type LucideIcon,
} from 'lucide-react'
import { IconButton } from '../common/IconButton'
import { useViewStore, type ToolId } from '../../stores/viewStore'
import { pickImages } from '../../modules/pdf-editor/editorTools'
import { openMarkDialog } from '../../stores/markDialogStore'

interface ToolDef {
  id: ToolId
  label: string
  icon: LucideIcon
  shortcut?: string
  /** Tools ship phase by phase; an unavailable tool is disabled and says so. */
  available: boolean
}

const TOOLS: ToolDef[] = [
  { id: 'select', label: 'Select', icon: MousePointer2, shortcut: 'V', available: true },
  { id: 'edit-text', label: 'Edit PDF text & images — click existing text or an image', icon: TextCursorInput, shortcut: 'E', available: true },
  { id: 'text', label: 'Add text — click on a page to type', icon: Type, shortcut: 'T', available: true },
  { id: 'image', label: 'Add image', icon: ImagePlus, shortcut: 'I', available: true },
  { id: 'signature', label: 'Add signature', icon: PenLine, available: true },
  { id: 'stamp', label: 'Add company stamp', icon: Stamp, available: true },
  { id: 'draw', label: 'Draw', icon: Pencil, shortcut: 'D', available: true },
  { id: 'markup', label: 'Highlight / underline / strike text', icon: Highlighter, shortcut: 'H', available: true },
  { id: 'shapes', label: 'Shapes and lines', icon: Shapes, shortcut: 'S', available: true },
  { id: 'move-area', label: 'Move area — e.g. a table, as a picture', icon: BoxSelect, shortcut: 'M', available: true },
  { id: 'whiteout', label: 'Whiteout (visual cover)', icon: Eraser, shortcut: 'W', available: true },
  { id: 'redact', label: 'Redact — permanently remove content', icon: EyeOff, shortcut: 'R', available: true },
  { id: 'note', label: 'Sticky note', icon: StickyNote, available: true },
]

export function ToolRail() {
  const activeTool = useViewStore((s) => s.activeTool)
  const pagesOpen = useViewStore((s) => s.pagesPanelOpen)

  return (
    <nav aria-label="Tools" className="scroll-thin flex w-14 shrink-0 flex-col items-center gap-1 overflow-y-auto border-r border-line bg-surface py-3">
      {TOOLS.map(({ id, label, icon: Icon, shortcut, available }) => (
        <IconButton
          key={id}
          label={available ? label : `${label} — coming soon`}
          shortcut={available ? shortcut : undefined}
          tooltipSide="right"
          className="h-10 w-10"
          active={activeTool === id}
          disabled={!available}
          data-testid={`tool-${id}`}
          onClick={() => {
            if (id === 'image') pickImages()
            else if (id === 'signature' || id === 'stamp') openMarkDialog(id)
            else useViewStore.setState({ activeTool: id })
          }}
        >
          <Icon className="h-[18px] w-[18px]" />
        </IconButton>
      ))}
      <div className="my-1 h-px w-8 bg-line" />
      <IconButton
        label={pagesOpen ? 'Hide pages' : 'Show pages'}
        tooltipSide="right"
        className="h-10 w-10"
        active={pagesOpen}
        onClick={() => useViewStore.setState({ pagesPanelOpen: !pagesOpen })}
        data-testid="toggle-pages"
      >
        <FileStack className="h-[18px] w-[18px]" />
      </IconButton>
    </nav>
  )
}
