import { useState } from 'react'
import { KeyRound } from 'lucide-react'
import { Dialog } from '../common/Dialog'
import { Button } from '../common/Button'
import { useDocumentStore } from '../../stores/documentStore'
import { closeDocument, submitPassword } from '../../modules/upload/documentSession'

export function PasswordDialog() {
  const status = useDocumentStore((s) => s.status)
  const passwordError = useDocumentStore((s) => s.passwordError)
  const [password, setPassword] = useState('')
  const open = status === 'password'

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!password) return
    void submitPassword(password)
    setPassword('')
  }

  return (
    <Dialog
      open={open}
      onClose={closeDocument}
      title="This PDF is password protected"
      description="Enter the document password to open it. The password is only used inside this browser tab and is never stored or sent anywhere."
    >
      <form onSubmit={submit} className="space-y-4">
        <label className="block">
          <span className="sr-only">Password</span>
          <span className="relative block">
            <KeyRound className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted" />
            <input
              type="password"
              autoFocus
              autoComplete="off"
              data-testid="password-input"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-invalid={Boolean(passwordError)}
              aria-describedby={passwordError ? 'password-error' : undefined}
              className="h-10 w-full rounded-lg border border-line bg-surface pr-3 pl-9 text-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent/20 aria-invalid:border-red-400"
              placeholder="Password"
            />
          </span>
        </label>
        {passwordError && (
          <p id="password-error" role="alert" className="text-sm text-red-700">
            {passwordError}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button onClick={closeDocument}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={!password}>
            Open
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
