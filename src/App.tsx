import { useEffect } from 'react'
import { LandingPage } from './components/landing/LandingPage'
import { EditorLayout } from './components/editor/EditorLayout'
import { PasswordDialog } from './components/dialogs/PasswordDialog'
import { useDocumentStore } from './stores/documentStore'
import { closeDocument } from './modules/upload/documentSession'
import { CloseDialog } from './components/dialogs/CloseDialog'
import { Toaster } from './components/common/Toaster'
import { MarkDialog } from './components/dialogs/MarkDialog'
import { hasUnsavedWork } from './stores/closeDialogStore'

export default function App() {
  const ready = useDocumentStore((s) => s.status === 'ready')

  // Release document memory if the tab is closed or navigated away.
  useEffect(() => {
    // Edits exist only in memory: warn before the tab is closed or reloaded.
    const beforeUnload = (e: BeforeUnloadEvent) => {
      if (hasUnsavedWork()) e.preventDefault()
    }
    window.addEventListener('beforeunload', beforeUnload)
    window.addEventListener('pagehide', closeDocument)
    return () => {
      window.removeEventListener('beforeunload', beforeUnload)
      window.removeEventListener('pagehide', closeDocument)
    }
  }, [])

  return (
    <>
      {ready ? <EditorLayout /> : <LandingPage />}
      <PasswordDialog />
      <CloseDialog />
      <MarkDialog />
      <Toaster />
    </>
  )
}
