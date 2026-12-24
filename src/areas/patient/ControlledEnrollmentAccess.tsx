import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { hasAuthFragment } from '../../data/controlled-recovery-url'
import type { ControlledPatientEnrollment } from '../../data'

type Phase = 'checking' | 'sign-in' | 'password' | 'ready'

/** Mount the registration form only after the temporary client is verified. */
export function ControlledEnrollmentAccess({ enrollment, children }: {
  enrollment: ControlledPatientEnrollment
  children: (enrollment: ControlledPatientEnrollment) => ReactNode
}) {
  const [phase, setPhase] = useState<Phase>('checking')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const lifecycle = useRef({ generation: 0 })
  const resume = useRef<Promise<boolean> | null>(null)

  useEffect(() => {
    const state = lifecycle.current
    const current = ++state.generation
    if (!resume.current) {
      const fragment = window.location.hash
      if (hasAuthFragment(fragment)) {
        // Remove sensitive callback data from browser history immediately.
        window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
        resume.current = enrollment.resumeRecovery(fragment).then(() => true)
      } else {
        resume.current = Promise.resolve(false)
      }
    }
    void resume.current.then(recovered => {
      if (state.generation === current) setPhase(recovered ? 'password' : 'sign-in')
    }).catch(() => {
      if (state.generation !== current) return
      setError('This recovery link is invalid, expired or not for the approved account. Request a new link.')
      setPhase('sign-in')
    })
    return () => {
      // StrictMode immediately remounts effects in development. Only an actual
      // exit closes the route-scoped client and any in-flight Auth action.
      const exited = ++state.generation
      queueMicrotask(() => {
        if (state.generation === exited) void enrollment.close()
      })
    }
  }, [enrollment])

  async function recover() {
    if (busy || !email.trim()) return
    setBusy(true); setError(''); setNotice('')
    try {
      await enrollment.requestRecovery(email, window.location.origin)
      setNotice('If recovery is available, a link will be sent to the account email. Open it in CareLink.')
    } catch {
      setNotice('If recovery is available, a link will be sent to the account email. Open it in CareLink.')
    } finally { setBusy(false) }
  }

  async function signIn(event: FormEvent) {
    event.preventDefault()
    setBusy(true); setError(''); setNotice('')
    try {
      await enrollment.signIn(email, password)
      setPhase('ready')
    } catch { setError('Email, password or enrollment eligibility could not be verified.') }
    finally { setPassword(''); setBusy(false) }
  }

  async function setNewPassword(event: FormEvent) {
    event.preventDefault()
    if (password.length < 10 || password !== confirmation) {
      setError('Use at least 10 characters and enter the same password twice.')
      return
    }
    setBusy(true); setError('')
    try {
      await enrollment.setPassword(password)
      setPhase('ready')
    } catch { setError('Password could not be updated. Choose a strong password or request a new recovery link.') }
    finally { setPassword(''); setConfirmation(''); setBusy(false) }
  }

  if (phase === 'ready') return children(enrollment)

  return <main className="b-registration">
    <section className="b-card mx-auto max-w-xl">
      <h1 className="font-display text-2xl font-bold text-navy">Continue patient enrollment</h1>
      <p className="mt-3 text-sm text-muted">For the approved fictional test account only. Verifying your email does not grant a CareLink role. Enrollment remains subject to the server allowlist and consent checks.</p>
      {phase === 'checking' && <p className="mt-4" role="status">Checking account…</p>}
      {phase === 'sign-in' && <form className="auth-form mt-4" onSubmit={event => void signIn(event)}>
        <label htmlFor="enrollment-email">Existing account email</label>
        <input id="enrollment-email" type="email" required autoComplete="username" value={email} onChange={event => setEmail(event.target.value)} />
        <label htmlFor="enrollment-password">Password</label>
        <input id="enrollment-password" type="password" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} />
        <button className="auth-primary mt-3 w-full" disabled={busy || !email.trim() || !password}>Continue with password</button>
        <button type="button" className="mt-3 text-sm font-semibold underline" disabled={busy || !email.trim()} onClick={() => void recover()}>Set or recover password by email</button>
      </form>}
      {phase === 'password' && <form className="auth-form mt-4" onSubmit={event => void setNewPassword(event)}>
        <p className="text-sm text-muted">Your recovery session was verified. Choose a unique, strong password of at least 10 characters.</p>
        <label htmlFor="enrollment-new-password">New password</label>
        <input id="enrollment-new-password" type="password" minLength={10} required autoComplete="new-password" value={password} onChange={event => setPassword(event.target.value)} />
        <label htmlFor="enrollment-confirm-password">Confirm password</label>
        <input id="enrollment-confirm-password" type="password" minLength={10} required autoComplete="new-password" value={confirmation} onChange={event => setConfirmation(event.target.value)} />
        <button className="auth-primary mt-3 w-full" disabled={busy}>Set password and continue</button>
      </form>}
      {notice && <p className="mt-4 text-sm" role="status">{notice}</p>}
      {error && <p className="mt-4 text-sm text-danger" role="alert">{error}</p>}
      <Link className="b-link mt-5 inline-flex" to="/signin?role=patient">Return to sign in</Link>
    </section>
  </main>
}
