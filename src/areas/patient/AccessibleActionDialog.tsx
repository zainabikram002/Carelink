import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

type Props = {
  labelledBy: string
  describedBy: string
  onClose: () => void
  closeDisabled?: boolean
  children: ReactNode
}

export function AccessibleActionDialog({ labelledBy, describedBy, onClose, closeDisabled = false, children }: Props) {
  const dialogRef = useRef<HTMLElement>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    const appRoot = document.getElementById('root')
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const wasInert = appRoot?.inert ?? false
    if (appRoot) appRoot.inert = true
    const initial = dialog?.querySelector<HTMLElement>('[data-dialog-initial-focus]')
    ;(initial ?? dialog)?.focus()
    return () => {
      if (appRoot) appRoot.inert = wasInert
      if (previouslyFocused?.isConnected) previouslyFocused.focus()
    }
  }, [])

  function handleKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key === 'Escape') {
      event.preventDefault()
      if (!closeDisabled) onClose()
      return
    }
    if (event.key !== 'Tab') return
    const focusable = dialogRef.current?.querySelectorAll<HTMLElement>(
      'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    )
    if (!focusable?.length) {
      event.preventDefault()
      dialogRef.current?.focus()
      return
    }
    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    if (event.shiftKey && (document.activeElement === first || !dialogRef.current?.contains(document.activeElement))) {
      event.preventDefault()
      last?.focus()
    } else if (!event.shiftKey && (document.activeElement === last || !dialogRef.current?.contains(document.activeElement))) {
      event.preventDefault()
      first?.focus()
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-slate-950/40 p-4" onMouseDown={event => {
      if (event.target === event.currentTarget) event.preventDefault()
    }}>
      <section
        ref={dialogRef}
        className="b-card w-full max-w-lg"
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        aria-describedby={describedBy}
        tabIndex={-1}
        onKeyDown={handleKeyDown}
      >
        {children}
      </section>
    </div>,
    document.body,
  )
}
