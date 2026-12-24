import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { hasAuthFragment } from '../../data/controlled-recovery-url'
import type { ControlledPatientEnrollment } from '../../data'

type Phase = 'checking' | 'signup' | 'email-pending' | 'sign-in' | 'phone' | 'code' | 'password' | 'ready'

/** Keep account creation and contact confirmation in a route-scoped Auth client. */
export function ControlledEnrollmentAccess({ enrollment, children }: {
  enrollment: ControlledPatientEnrollment
  children: (enrollment: ControlledPatientEnrollment) => ReactNode
}) {
  const [phase, setPhase] = useState<Phase>('checking')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [phone, setPhone] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const lifecycle = useRef({ generation: 0 })
  const resume = useRef<Promise<Phase> | null>(null)

  useEffect(() => {
    const state = lifecycle.current
    const current = ++state.generation
    if (!resume.current) {
      const fragment = window.location.hash
      if (hasAuthFragment(fragment)) {
        window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
        resume.current = (async () => {
          const params = new URLSearchParams(fragment.replace(/^#/, ''))
          if (params.get('type') === 'signup') {
            const result = await enrollment.resumeEmailConfirmation(fragment)
            return result.phoneConfirmed ? 'ready' : 'phone'
          }
          if (params.get('type') === 'recovery') {
            await enrollment.resumeRecovery(fragment)
            return 'password'
          }
          throw new Error('Confirmation link unavailable.')
        })()
      } else resume.current = Promise.resolve('signup')
    }
    void resume.current.then(next => {
      if (state.generation === current) setPhase(next)
    }).catch(() => {
      if (state.generation !== current) return
      setError('This confirmation link is invalid or expired. Start again or request a new link.')
      setPhase('signup')
    })
    return () => {
      const exited = ++state.generation
      queueMicrotask(() => { if (state.generation === exited) void enrollment.close() })
    }
  }, [enrollment])

  async function createAccount(event: FormEvent) {
    event.preventDefault()
    if (password.length < 10 || password !== confirmation) {
      setError('Use at least 10 characters and enter the same password twice.')
      return
    }
    setBusy(true); setError(''); setNotice('')
    try {
      await enrollment.signUp(email, password, window.location.origin)
      setPassword(''); setConfirmation('')
      setPhase('email-pending')
      setNotice('Check your inbox and open the CareLink confirmation link. We will ask you to verify your phone before collecting enrollment details.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Account signup is unavailable.')
    } finally { setBusy(false) }
  }

  async function signIn(event: FormEvent) {
    event.preventDefault()
    setBusy(true); setError(''); setNotice('')
    try {
      const result = await enrollment.signIn(email, password)
      setPassword('')
      setPhase(result.phoneConfirmed ? 'ready' : 'phone')
    } catch { setError('Email confirmation or account authentication failed.') }
    finally { setBusy(false) }
  }

  async function recover() {
    if (busy || !email.trim()) return
    setBusy(true); setError(''); setNotice('')
    try { await enrollment.requestRecovery(email, window.location.origin) }
    finally {
      setNotice('If recovery is available, a link will be sent to the account email.')
      setBusy(false)
    }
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
      setPhase(await enrollment.getIdentity() ? 'ready' : 'phone')
    } catch { setError('Password could not be updated. Request a new recovery link.') }
    finally { setPassword(''); setConfirmation(''); setBusy(false) }
  }

  async function sendPhoneCode(event: FormEvent) {
    event.preventDefault()
    setBusy(true); setError(''); setNotice('')
    try {
      await enrollment.requestPhoneChange(phone)
      setPhase('code')
      setNotice('Enter the six-digit code sent by Supabase Auth. Keep it private.')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Supabase could not send a code.') }
    finally { setBusy(false) }
  }

  async function verifyPhone(event: FormEvent) {
    event.preventDefault()
    setBusy(true); setError(''); setNotice('')
    try {
      await enrollment.verifyPhoneChange(phone, code)
      setCode('')
      setPhase('ready')
      setNotice('Supabase Auth confirmed your email and phone. You may now complete patient enrollment.')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Phone confirmation failed.') }
    finally { setBusy(false) }
  }

  if (phase === 'ready') return <>
    {notice && <p className="mx-auto mt-4 max-w-3xl rounded-control bg-ice p-3 text-sm" role="status">{notice}</p>}
    {children(enrollment)}
  </>

  return <main className="b-registration">
    <section className="b-card mx-auto max-w-xl">
      <h1 className="font-display text-2xl font-bold text-navy">Create your patient account</h1>
      <p className="mt-3 text-sm text-muted">Email confirmation and a confirmed phone are required before enrollment. No CareLink role or patient record is created by Auth signup.</p>
      {phase === 'checking' && <p className="mt-4" role="status">Checking confirmation link…</p>}
      {phase === 'signup' && <form className="auth-form mt-4" onSubmit={event => void createAccount(event)}>
        <label htmlFor="enrollment-email">Email address</label>
        <input id="enrollment-email" type="email" required autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} />
        <label htmlFor="enrollment-password">Password</label>
        <input id="enrollment-password" type="password" minLength={10} required autoComplete="new-password" value={password} onChange={event => setPassword(event.target.value)} />
        <label htmlFor="enrollment-password-confirm">Confirm password</label>
        <input id="enrollment-password-confirm" type="password" minLength={10} required autoComplete="new-password" value={confirmation} onChange={event => setConfirmation(event.target.value)} />
        <button className="auth-primary mt-3 w-full" disabled={busy}>{busy ? 'Creating account…' : 'Create account and send confirmation'}</button>
        <button type="button" className="mt-3 text-sm font-semibold underline" disabled={busy} onClick={() => { setError(''); setPhase('sign-in') }}>Already have an account? Sign in</button>
      </form>}
      {phase === 'email-pending' && <p className="mt-4 rounded-control bg-ice p-4 text-sm" role="status">{notice}</p>}
      {phase === 'sign-in' && <form className="auth-form mt-4" onSubmit={event => void signIn(event)}>
        <label htmlFor="enrollment-login-email">Account email</label>
        <input id="enrollment-login-email" type="email" required autoComplete="username" value={email} onChange={event => setEmail(event.target.value)} />
        <label htmlFor="enrollment-login-password">Password</label>
        <input id="enrollment-login-password" type="password" required autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} />
        <button className="auth-primary mt-3 w-full" disabled={busy}>{busy ? 'Checking account…' : 'Continue'}</button>
        <button type="button" className="mt-3 text-sm font-semibold underline" disabled={busy || !email.trim()} onClick={() => void recover()}>Recover password by email</button>
      </form>}
      {phase === 'password' && <form className="auth-form mt-4" onSubmit={event => void setNewPassword(event)}>
        <label htmlFor="enrollment-new-password">New password</label>
        <input id="enrollment-new-password" type="password" minLength={10} required autoComplete="new-password" value={password} onChange={event => setPassword(event.target.value)} />
        <label htmlFor="enrollment-new-password-confirm">Confirm password</label>
        <input id="enrollment-new-password-confirm" type="password" minLength={10} required autoComplete="new-password" value={confirmation} onChange={event => setConfirmation(event.target.value)} />
        <button className="auth-primary mt-3 w-full" disabled={busy}>Set password and continue</button>
      </form>}
      {phase === 'phone' && <form className="auth-form mt-4" onSubmit={event => void sendPhoneCode(event)}>
        <label htmlFor="enrollment-phone">Phone number</label>
        <input id="enrollment-phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="+923001234567" required value={phone} onChange={event => setPhone(event.target.value)} />
        <button className="auth-primary mt-3 w-full" disabled={busy || !phone.trim()}>{busy ? 'Requesting code…' : 'Send phone verification code'}</button>
      </form>}
      {phase === 'code' && <form className="auth-form mt-4" onSubmit={event => void verifyPhone(event)}>
        <label htmlFor="enrollment-phone-code">Six-digit SMS code</label>
        <input id="enrollment-phone-code" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={code} onChange={event => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} />
        <button className="auth-primary mt-3 w-full" disabled={busy || code.length !== 6}>{busy ? 'Verifying code…' : 'Verify phone'}</button>
        <button type="button" className="mt-3 text-sm font-semibold underline" onClick={() => setPhase('phone')}>Change phone number</button>
      </form>}
      {notice && phase !== 'email-pending' && <p className="mt-4 rounded-control bg-ice p-3 text-sm" role="status">{notice}</p>}
      {error && <p className="mt-4 text-sm text-danger" role="alert">{error}</p>}
      <Link className="b-link mt-5 inline-flex" to="/signin?role=patient">Return to patient sign in</Link>
    </section>
  </main>
}
