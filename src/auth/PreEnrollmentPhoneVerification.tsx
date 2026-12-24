import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { preEnrollmentPhoneAuth } from '../data'
import { PreEnrollmentPhoneAuthError } from '../data/supabase/pre-enrollment-phone'

type Step = 'sign-in' | 'phone' | 'code' | 'complete'

function messageFor(error: unknown) {
  if (!(error instanceof PreEnrollmentPhoneAuthError)) return 'The request could not be completed. Try again later.'
  switch (error.code) {
    case 'email_unconfirmed': return 'Confirm the account email before verifying a phone number.'
    case 'phone_invalid': return 'Enter a phone number in international format, such as + followed by the country code and number.'
    case 'phone_confirmation_required': return 'Phone confirmations are not enabled for this Supabase project. Stop here and contact the project owner.'
    case 'phone_send_failed': return 'Supabase could not send a code. Check the phone number and SMS provider configuration.'
    case 'otp_invalid': return 'The code could not be verified. Check it and try again.'
    case 'phone_not_confirmed': return 'Supabase did not confirm this phone number. Do not continue to enrollment.'
    case 'not_signed_in': return 'Your temporary verification session ended. Sign in again.'
    case 'sign_in_failed': return 'Email or password is incorrect.'
    case 'session_cleanup_failed': return 'The temporary verification session could not be cleared. Retry sign out before leaving this screen.'
  }
}

export function PreEnrollmentPhoneVerification() {
  const navigate = useNavigate()
  const [step, setStep] = useState<Step>('sign-in')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [phone, setPhone] = useState('')
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => () => {
    if (preEnrollmentPhoneAuth) void preEnrollmentPhoneAuth.signOut().catch(() => undefined)
  }, [])

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!preEnrollmentPhoneAuth) return
    setBusy(true); setError(''); setStatus('')
    try {
      const result = await preEnrollmentPhoneAuth.signIn(email, password)
      setPassword('')
      if (result.phoneConfirmed) {
        setStep('complete')
        setStatus('This Auth account already has a confirmed phone number.')
      } else {
        setStep('phone')
      }
    } catch (cause) {
      setError(messageFor(cause))
    } finally { setBusy(false) }
  }

  async function sendCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!preEnrollmentPhoneAuth) return
    setBusy(true); setError(''); setStatus('')
    try {
      const result = await preEnrollmentPhoneAuth.requestPhoneChange(phone)
      if (result === 'already_verified') {
        await preEnrollmentPhoneAuth.signOut()
        setStep('complete')
        setStatus('This phone number is already confirmed on this Auth account.')
      } else {
        setStep('code')
        setStatus('Enter the six-digit code sent by Supabase Auth. Keep it private.')
      }
    } catch (cause) {
      setError(messageFor(cause))
    } finally { setBusy(false) }
  }

  async function verifyCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!preEnrollmentPhoneAuth) return
    setBusy(true); setError(''); setStatus('')
    try {
      await preEnrollmentPhoneAuth.verifyPhoneChange(phone, code)
      setCode('')
      setStep('complete')
      setStatus('Supabase Auth confirmed this phone number. No CareLink role or patient record was created.')
    } catch (cause) {
      setError(messageFor(cause))
    } finally { setBusy(false) }
  }

  async function exitVerification() {
    await preEnrollmentPhoneAuth?.signOut()
    setPassword(''); setCode(''); setError(''); setStatus('')
    setStep('sign-in')
  }

  async function returnToPortalSignIn() {
    if (!preEnrollmentPhoneAuth) { navigate('/signin'); return }
    setBusy(true); setError(''); setStatus('')
    try {
      await preEnrollmentPhoneAuth.signOut()
      navigate('/signin')
    } catch (cause) {
      setError(messageFor(cause))
    } finally { setBusy(false) }
  }

  return <main className="px-5 pb-10 pt-5 sm:pt-10">
    <section className="auth-message" aria-labelledby="phone-verification-heading">
      <h1 id="phone-verification-heading">Verify phone before enrollment</h1>
      <p className="mb-4 text-sm text-slate-600">
        This uses Supabase Auth only. It does not assign a patient or doctor role, create a CareLink profile,
        or open enrollment.
      </p>

      {!preEnrollmentPhoneAuth ? <p role="alert" className="text-sm text-danger">
        Live Supabase Auth is unavailable in this build. Mock OTP is not accepted for contact verification.
      </p> : <>
        {step === 'sign-in' && <form className="auth-form" noValidate onSubmit={event => void signIn(event)}>
          <p className="text-sm text-slate-600">Sign in to the existing confirmed-email account. No account is created here.</p>
          <label htmlFor="pre-enrollment-email">Email address</label>
          <input id="pre-enrollment-email" type="email" autoComplete="username" required
            value={email} onChange={event => setEmail(event.target.value)} />
          <label htmlFor="pre-enrollment-password">Password</label>
          <input id="pre-enrollment-password" type="password" autoComplete="current-password" required
            value={password} onChange={event => setPassword(event.target.value)} />
          <button className="auth-primary mt-5 w-full" disabled={busy || !email.trim() || !password}>
            {busy ? 'Checking account…' : 'Continue'}
          </button>
        </form>}

        {step === 'phone' && <form className="auth-form" noValidate onSubmit={event => void sendCode(event)}>
          <p className="text-sm text-slate-600">Enter the controlled phone number for this account. Use international E.164 format.</p>
          <label htmlFor="pre-enrollment-phone">Phone number</label>
          <input id="pre-enrollment-phone" type="tel" inputMode="tel" autoComplete="tel" required
            placeholder="+ followed by country code and number" value={phone} onChange={event => setPhone(event.target.value)} />
          <button className="auth-primary mt-5 w-full" disabled={busy || !phone.trim()}>
            {busy ? 'Requesting code…' : 'Send verification code'}
          </button>
          <button type="button" className="mt-3 w-full text-sm font-semibold underline" onClick={() => void exitVerification()}>
            Sign out
          </button>
        </form>}

        {step === 'code' && <form className="auth-form" noValidate onSubmit={event => void verifyCode(event)}>
          <p className="text-sm text-slate-600">Enter the code delivered to the controlled phone. Never share it with anyone.</p>
          <label htmlFor="pre-enrollment-code">Six-digit SMS code</label>
          <input id="pre-enrollment-code" type="text" inputMode="numeric" autoComplete="one-time-code"
            pattern="[0-9]{6}" maxLength={6} required value={code}
            onChange={event => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} />
          <button className="auth-primary mt-5 w-full" disabled={busy || code.length !== 6}>
            {busy ? 'Verifying code…' : 'Verify phone'}
          </button>
          <button type="button" className="mt-3 w-full text-sm font-semibold underline" onClick={() => setStep('phone')}>
            Change phone number
          </button>
        </form>}

        {step === 'complete' && <div>
          <p className="rounded-control bg-ice p-3 text-sm" role="status">{status}</p>
          <p className="mt-3 text-sm text-slate-600">Enrollment remains subject to its separate server gate and allowlist.</p>
          <button type="button" className="mt-4 text-sm font-semibold underline" onClick={() => void exitVerification()}>
            Finish and sign out
          </button>
        </div>}
      </>}

      {error && <p className="mt-3 text-sm text-danger" role="alert">{error}</p>}
      {status && step !== 'complete' && <p className="mt-3 rounded-control bg-ice p-3 text-sm" role="status">{status}</p>}
      <p className="mt-5 border-t border-line pt-4 text-sm text-slate-600">
        <Link className="font-semibold underline" to="/signin" onClick={event => {
          event.preventDefault()
          void returnToPortalSignIn()
        }}>Return to Portal sign in</Link>
      </p>
    </section>
  </main>
}
