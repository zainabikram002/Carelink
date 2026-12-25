import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { hasAuthFragment } from '../../data/controlled-recovery-url'
import { Link } from 'react-router-dom'
import { createDoctorPasswordRecovery } from '../../data'

type Phase = 'checking' | 'request' | 'password' | 'complete'

export function DoctorPasswordRecoveryPage() {
  const recovery = useMemo(() => createDoctorPasswordRecovery?.(), [])
  const [phase, setPhase] = useState<Phase>('checking')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const lifecycle = useRef({ generation: 0 })

  const callback = useRef<Promise<void> | null>(null)
  useEffect(() => {
    const fragment = window.location.hash
    if (hasAuthFragment(fragment)) {
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
      if (recovery && !callback.current) callback.current = recovery.resume(fragment)
    }
    if (!recovery) { setError('Live account recovery is unavailable in this build.'); setPhase('request'); return }
    const state = lifecycle.current
    const current = ++state.generation
    if (callback.current) {
      void callback.current.then(() => {
        if (state.generation === current) setPhase('password')
      }).catch(() => {
        if (state.generation !== current) return
        setError('This recovery link is invalid, expired or not for a confirmed account. Request a new link.')
        setPhase('request')
      })
    } else setPhase('request')
    return () => {
      const exited = ++state.generation
      queueMicrotask(() => { if (state.generation === exited) void recovery.close() })
    }
  }, [recovery])

  async function request(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!recovery || busy || !email.trim()) return
    setBusy(true); setError(''); setStatus('')
    try { await recovery.request(email, window.location.origin) } catch { /* Keep account existence private. */ }
    setStatus('If recovery is available, a link will be sent to the account email. Open it in CareLink.')
    setBusy(false)
  }

  async function update(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!recovery || busy) return
    if (password.length < 10 || password !== confirmation) {
      setError('Use at least 10 characters and enter the same password twice.')
      return
    }
    setBusy(true); setError('')
    try {
      await recovery.setPassword(password)
      setPassword(''); setConfirmation('')
      setPhase('complete')
    } catch {
      setError('Password could not be updated. Request a new recovery link and try again.')
      setPassword(''); setConfirmation('')
    } finally { setBusy(false) }
  }

  return <main className="px-5 pb-10 pt-5 sm:pt-10">
    <section className="auth-message" aria-labelledby="doctor-recovery-heading">
      <h1 id="doctor-recovery-heading">Doctor account password recovery</h1>
      <p className="mb-4 text-sm text-slate-600">
        This restores access to an existing confirmed-email Auth identity. It does not assign a doctor role or open enrollment.
      </p>
      {phase === 'checking' && <p role="status">Checking the recovery link…</p>}
      {recovery && phase === 'request' && <form className="auth-form" onSubmit={event => void request(event)}>
        <label htmlFor="doctor-recovery-email">Existing account email</label>
        <input id="doctor-recovery-email" type="email" required autoComplete="email" value={email}
          onChange={event => setEmail(event.target.value)} />
        <button className="auth-primary mt-4 w-full" disabled={busy || !email.trim()}>
          {busy ? 'Requesting link…' : 'Send recovery link'}
        </button>
      </form>}
      {phase === 'password' && <form className="auth-form" onSubmit={event => void update(event)}>
        <p className="text-sm text-slate-600">The email recovery link is verified. Choose a unique password of at least 10 characters.</p>
        <label htmlFor="doctor-new-password">New password</label>
        <input id="doctor-new-password" type="password" minLength={10} required autoComplete="new-password"
          value={password} onChange={event => setPassword(event.target.value)} />
        <label htmlFor="doctor-confirm-password">Confirm password</label>
        <input id="doctor-confirm-password" type="password" minLength={10} required autoComplete="new-password"
          value={confirmation} onChange={event => setConfirmation(event.target.value)} />
        <button className="auth-primary mt-4 w-full" disabled={busy}>
          {busy ? 'Updating password…' : 'Set password'}
        </button>
      </form>}
      {phase === 'complete' && <div>
        <p className="rounded-control bg-ice p-3 text-sm" role="status">Password updated. The temporary recovery session was signed out.</p>
        <p className="mt-3 text-sm text-slate-600">Doctor enrollment remains unavailable until its separate scanner clearance.</p>
      </div>}
      {status && <p className="mt-4 rounded-control bg-ice p-3 text-sm" role="status">{status}</p>}
      {error && <p className="mt-4 text-sm text-danger" role="alert">{error}</p>}
      <Link className="mt-5 inline-block text-sm font-semibold underline" to="/signin?role=doctor">Return to doctor sign in</Link>
    </section>
  </main>
}
