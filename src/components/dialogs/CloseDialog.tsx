import { Dialog } from '../common/Dialog'
import { Button } from '../common/Button'
import { closeDocument } from '../../modules/upload/documentSession'
import { useCloseDialog } from '../../stores/closeDialogStore'

export function CloseDialog() {
  const open = useCloseDialog((s) => s.open)
  const dismiss = () => useCloseDialog.setState({ open: false })
  return (
    <Dialog
      open={open}
      onClose={dismiss}
      title="Close without keeping your changes?"
      description="Your edits exist only in this browser tab. Closing the document discards them and clears it from memory."
      footer={
        <>
          <Button onClick={dismiss}>Keep editing</Button>
          <Button
            variant="danger"
            data-testid="confirm-close"
            onClick={() => {
              dismiss()
              closeDocument()
            }}
          >
            Discard & close
          </Button>
        </>
      }
    />
  )
}
