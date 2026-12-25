import { useEffect, useState } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { ArrowRight, Eye, EyeOff, LockKeyhole, Plus } from 'lucide-react'
import { siteRoles, type UserRole } from '../contract/enums'
import { roleHome } from '../contract/routes'
import { ApiError } from '../contract/errors'
import { signInSchema } from '../contract/schemas'
import { api, data, demo, localSetup, site } from '../data'
import copy from '../i18n/en.json'
import { useSession } from './SessionProvider'

const t = copy.auth
const roles = siteRoles[site]

function Illustration() {
  const portal = import.meta.env.MODE !== 'admin'
  const rows = portal
    ? [[t.consultation, 'City General Hospital'], [t.imaging, 'Northside Clinic']]
    : [[copy.roles.hospital_admin, 'Hospital operations'], [copy.roles.main_admin, 'Platform oversight']]
  return <aside className="auth-art" aria-hidden>
    <Plus className="auth-mark" strokeWidth={4} />
    <div className="auth-art-card">
      <span className="text-[10px] font-bold tracking-[.15em] text-slate-600">CARELINK</span>
      <h2 className="mb-3 mt-1 font-display text-2xl font-extrabold tracking-tight">
        {portal ? t.timeline : 'Administration'}
      </h2>
      {rows.map(([title, detail]) => <div key={title} className="flex items-center gap-3 border-t border-line py-3">
        <span className="size-2 rounded-full bg-[#537d9f]" />
        <div><strong className="block text-sm">{title}</strong><span className="block text-xs text-slate-600">{detail}</span></div>
      </div>)}
      <div className="flex items-center gap-2 border-t border-line pt-3 text-xs font-medium text-slate-600">
        <LockKeyhole size={14} />{portal ? t.privacy : 'Administrative access only'}
      </div>
    </div>
  </aside>
}

type RecoveryStart = { email: string; hasCode: boolean }

function LoginForm({ role, recover, success }: { role: UserRole; recover: (start: RecoveryStart) => void; success: boolean }) {
  const { signIn, expired } = useSession()
  const [visible, setVisible] = useState(false)
  const { register, handleSubmit, getValues, reset, setError, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(signInSchema(site)),
    defaultValues: { email: '', password: '', role },
  })

  const submit = handleSubmit(async values => {
    try {
      await signIn(values.email, values.password, values.role)
    } catch (e) {
      const message = e instanceof ApiError
        ? (e.code === 'UNAUTHENTICATED' || e.code === 'FORBIDDEN' ? t.invalid : e.message)
        : t.error
      setError('root', { message })
    }
  })
  if (!demo && !data.configured) return <p role="status" className="mt-5 text-slate-600">
    {t.livePending} {copy.setup}
  </p>
  const details = demo
  return <form className="auth-form" noValidate onSubmit={submit}>
    <input type="hidden" {...register('role')} />
    {expired && <p role="status">{t.expired}</p>}
    {success && <p role="status">{demo ? t.resetDone : t.setupDone}</p>}
    <label htmlFor="email">{t.email}</label>
    <input type="email" id="email" autoComplete="username" placeholder="name@example.com"
      aria-invalid={!!errors.email} aria-describedby={errors.email && 'email-error'} {...register('email')} />
    {errors.email && <p id="email-error" role="alert">{t.emailError}</p>}
    <label htmlFor="password">{t.password}</label>
    <div className="relative">
      <input type={visible ? 'text' : 'password'} id="password" autoComplete="current-password"
        className="pr-12" aria-invalid={!!errors.password} aria-describedby={errors.password && 'password-error'}
        {...register('password')} />
      <button className="absolute inset-y-0 right-0 grid w-11 place-items-center rounded-control text-slate-600"
        type="button" aria-label={visible ? t.hide : t.show} onClick={() => setVisible(!visible)}>
        {visible ? <EyeOff size={18} /> : <Eye size={18} />}
      </button>
    </div>
    {errors.password && <p id="password-error" role="alert">{t.passwordError}</p>}
    {(details || localSetup) && <button type="button" className="ml-auto mt-3 block text-sm font-semibold hover:underline"
      onClick={() => recover({ email: getValues('email'), hasCode: false })}>{t.forgot}</button>}
    {localSetup && <button type="button" className="ml-auto mt-3 block text-sm font-semibold hover:underline"
      onClick={() => recover({ email: '', hasCode: true })}>{t.haveCode}</button>}
    {errors.root && <p role="alert">{errors.root.message}</p>}
    <button className="auth-primary mt-5 w-full" disabled={isSubmitting}>
      {isSubmitting ? t.signingIn : copy.signIn}<ArrowRight size={18} aria-hidden />
    </button>
    {details && <button type="button" className="mt-3 w-full rounded-control border border-line bg-paper p-2 text-sm hover:bg-ice"
      disabled={isSubmitting} onClick={() => reset({ ...details.credentials(role), role })}>
      <strong>{t.fill}</strong><span className="block text-xs text-slate-600">{t.demoHelp}</span>
    </button>}
  </form>
}

function Recovery({ email, hasCode, close }: RecoveryStart & { close: (success: boolean) => void }) {
  const [sent, setSent] = useState(hasCode)
  const { register, handleSubmit, setError, setFocus, formState: { errors, isSubmitting } } = useForm({
    defaultValues: { email, code: '', password: '' },
  })
  useEffect(() => { setFocus(sent ? 'code' : 'email') }, [sent, setFocus])
  const submit = handleSubmit(async values => {
    try {
      if (!sent) {
        await api.auth.requestPasswordReset(values.email)
        setSent(true)
      } else {
        await api.auth.resetPassword(values.code, values.password)
        close(true)
      }
    } catch (e) {
      setError('root', { message: e instanceof ApiError ? e.message : t.error })
    }
  })
  return <form className="auth-form" onSubmit={submit}>
    <p className="mt-4 text-sm text-slate-600">{demo ? t.resetHelp : sent ? t.codeHelp : t.localHelp}</p>
    {!sent ? <>
      <label htmlFor="reset-email">{t.email}</label>
      <input key="email" id="reset-email" type="email" required autoComplete="email" {...register('email')} />
    </> : <>
      <label htmlFor="code">{demo ? t.otp + ' · ' + demo.otp : t.setupCode}</label>
      <input key="code" id="code" type={demo ? 'text' : 'password'} required inputMode={demo ? 'numeric' : 'text'}
        pattern={demo ? '[0-9]{6}' : undefined} autoComplete="one-time-code" {...register('code')} />
      <label htmlFor="new-password">{t.newPassword}</label>
      <input id="new-password" required minLength={10} type="password" autoComplete="new-password"
        aria-describedby="password-help" {...register('password')} />
      <p className="mt-2 text-sm text-slate-600" id="password-help">{t.newPasswordHelp}</p>
    </>}
    {errors.root && <p role="alert">{errors.root.message}</p>}
    <button disabled={isSubmitting} className="auth-primary mt-5 w-full">
      {isSubmitting ? t.pending : sent ? t.reset : t.continue}
    </button>
    <button type="button" className="mt-4 font-semibold" onClick={() => close(false)}>{t.cancel}</button>
  </form>
}

function Panel({ role, signup }: { role: UserRole; signup: boolean }) {
  const [recovery, setRecovery] = useState<RecoveryStart | null>(null)
  const [success, setSuccess] = useState(false)
  const registering = role === 'patient' || role === 'doctor'
  return <section className="auth-panel">
    <h1>{recovery !== null ? t.reset : signup ? t.create : `${copy.roles[role]} sign in`}</h1>
    {recovery !== null
      ? <Recovery {...recovery} close={ok => { setRecovery(null); setSuccess(ok) }} />
      : <>
        <nav className="auth-roles" aria-label={copy.chooseRole}>
          {roles.map(r => <Link key={r} aria-current={r === role ? 'page' : undefined}
            to={signup && (r === 'patient' || r === 'doctor') ? '/signup/' + r : '/signin?role=' + r}>
            {copy.roles[r]}
          </Link>)}
        </nav>
        {registering && <div className="auth-tabs">
          <Link aria-current={!signup ? 'page' : undefined} to={'/signin?role=' + role}>{copy.signIn}</Link>
          <Link aria-current={signup ? 'page' : undefined} to={'/signup/' + role}>{t.create}</Link>
        </div>}
        {signup ? <p role="status" className="mt-5">{t.registrationPending}</p> :
          <LoginForm role={role} recover={setRecovery} success={success} />}
        {!signup && site === 'portal' && role === 'doctor' && !demo && data.mode === 'supabase' && data.configured &&
          <Link className="mt-4 block text-sm font-semibold underline" to="/recover/doctor">Set or recover doctor password</Link>}
        {import.meta.env.VITE_PATIENT_SMS_READY === 'true' && site === 'portal' && (role === 'patient' || role === 'doctor') && !signup && recovery === null &&
          <Link className="mt-5 block text-sm font-semibold underline" to="/verify-phone">
            Verify phone before enrollment
          </Link>}
      </>}
    {demo && <p className="mt-4 text-center text-xs text-slate-600">{t.demoOnly}</p>}
  </section>
}

export function Unavailable() {
  return <section className="auth-message">
    <h1>{copy.unknown}</h1>
    <p>{copy.wrongSite}</p>
    <Link className="mt-3 block font-semibold underline" to="/">{copy.back}</Link>
  </section>
}

export function SignIn({ signup }: { signup?: 'patient' | 'doctor' }) {
  const [params] = useSearchParams()
  const { session } = useSession()
  const selected = signup ?? params.get('role') ?? roles[0]
  const role = roles.find(r => r === selected)
  if (!role) return <Unavailable />
  if (session) return <Navigate to={roleHome[session.active.role]} replace />
  return <div className="auth-columns">
    <Illustration />
    <Panel key={role + Boolean(signup)} role={role} signup={!!signup} />
  </div>
}
