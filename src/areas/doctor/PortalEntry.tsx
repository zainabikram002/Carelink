import { useNavigate, Link } from 'react-router-dom'
import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSession } from '../../auth/SessionProvider'
import { data, doctorEnrollment } from '../../data'
import { appointments, demoHospitals, patientIdentity } from '../../data/c-portal'
import { PatientAppointments } from '../booking'
import { DoctorOnboarding } from './pages/DoctorOnboarding'
import { createDoctorRegistration } from './backend/onboarding-port'
import { preparePortalDoctorEnrollment } from './backend/portal-continuations'

export function Registration() {
  const navigate = useNavigate()
  const doctorEnrollmentService = doctorEnrollment
  const hospitals = useQuery({ queryKey: ['doctor-signup-directory'], queryFn: demoHospitals,
    enabled: data.mode === 'mock', retry: false })
  const enrollment = useQuery({ queryKey: ['doctor-confirmed-enrollment-context'],
    queryFn: async () => {
      if (window.location.hash) {
        const fragment = window.location.hash
        window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
        await doctorEnrollmentService?.resumeEmailConfirmation(fragment)
      }
      return preparePortalDoctorEnrollment()
    }, enabled: data.mode === 'supabase', retry: false, gcTime: 0 })
  if (data.mode === 'supabase') return enrollment.isPending
    ? <p role="status" className="auth-message">Checking confirmed Auth identity and enrollment availability...</p>
    : enrollment.data ? <DoctorOnboarding mode="supabase" identity={enrollment.data.identity}
      register={enrollment.data.register} hospitals={enrollment.data.hospitals}
      directoryState="ready" reloadDirectory={()=>void enrollment.refetch()}
      onSignIn={()=>navigate('/signin?role=doctor')} />
      : import.meta.env.VITE_C_DOCTOR_EMAIL_ONLY_ENROLLMENT_ENABLED === 'true' && doctorEnrollmentService
        ? <DoctorEmailSignup signUp={doctorEnrollmentService.signUp} signIn={async(email,password)=>{
            const service=doctorEnrollmentService
            if(!service)throw new Error('Enrollment unavailable.')
            await service.signIn(email,password)
            const result=await enrollment.refetch()
            if(!result.data)throw new Error('Enrollment context unavailable.')
          }} />
        : <section className="auth-message"><h1>Doctor registration</h1>
          <p role="alert">Email-only doctor enrollment is unavailable. Try again later or sign in with a confirmed account.</p>
          <button onClick={()=>void enrollment.refetch()}>Retry</button>{' '}<Link to="/signin?role=doctor">Doctor sign in</Link></section>
  // This receipt exists for one submission only. Never store credentials or evidence.
  const register = createDoctorRegistration({
    async stage() { return { enrollmentId: crypto.randomUUID() } },
    async complete({ workplace }) {
      return { licenceStatus: 'pending', affiliationStatus: workplace === 'hospital' ? 'pending' : 'not_requested' }
    },
  })
  return <DoctorOnboarding hospitals={hospitals.data ?? []} mode="mock"
    directoryState={hospitals.isPending ? 'loading' : hospitals.isError ? 'error' : 'ready'}
    reloadDirectory={() => void hospitals.refetch()} register={register}
    onSignIn={() => navigate('/signin?role=doctor')} />
}

function DoctorEmailSignup({signUp,signIn}:{
  signUp:(email:string,password:string,origin:string)=>Promise<{confirmationRequired:true}>
  signIn:(email:string,password:string)=>Promise<void>
}) {
  const [email,setEmail]=useState('')
  const [password,setPassword]=useState('')
  const [confirmation,setConfirmation]=useState('')
  const [busy,setBusy]=useState(false)
  const [sent,setSent]=useState(false)
  const [existing,setExisting]=useState(false)
  const [error,setError]=useState('')
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();setError('')
    if((existing&&!password)||(!existing&&(password.length<10||password!==confirmation))){setError(existing?'Enter your password.':'Use at least 10 characters and enter the same password twice.');return}
    setBusy(true)
    try {
      if(existing){await signIn(email,password);setPassword('');return}
      await signUp(email,password,window.location.origin);setPassword('');setConfirmation('');setSent(true)
    }
    catch { setError('Could not start email enrollment. Sign in if you already have an account, or try again later.') }
    finally { setBusy(false) }
  }
  return <section className="auth-panel">
    <h1>Doctor email enrollment</h1>
    {sent ? <p role="status">Check your email and open the CareLink confirmation link to continue. No phone number or SMS code is required.</p> : <>
      <p className="mt-2 text-sm text-slate-600">Confirm your email to create an application. Licence and workplace review are still required before clinical access.</p>
      <form className="auth-form mt-5" onSubmit={event=>void submit(event)}>
        <label htmlFor="doctor-email">Email</label><input id="doctor-email" type="email" autoComplete="email" required maxLength={254} value={email} onChange={event=>setEmail(event.target.value)} />
        <label htmlFor="doctor-password">Password</label><input id="doctor-password" type="password" autoComplete={existing?'current-password':'new-password'} required minLength={existing?undefined:10} value={password} onChange={event=>setPassword(event.target.value)} />
        {!existing&&<><label htmlFor="doctor-confirm-password">Confirm password</label><input id="doctor-confirm-password" type="password" autoComplete="new-password" required minLength={10} value={confirmation} onChange={event=>setConfirmation(event.target.value)} /></>}
        {error&&<p role="alert">{error}</p>}
        <button className="auth-primary w-full" disabled={busy}>{busy?'Sending…':'Create account and send confirmation email'}</button>
      </form>
    </>}
    {!sent&&<button className="mt-4 text-sm font-semibold underline" type="button" onClick={()=>{setExisting(!existing);setError('');setPassword('');setConfirmation('')}}>{existing?'Create a new account':'Already have an account? Continue with email'}</button>}
    <p className="mt-3 text-sm"><Link to="/signin?role=doctor">Doctor sign in</Link></p>
  </section>
}

export function Booking({ book }: { book: boolean }) {
  const { session, signOut } = useSession()
  const userId = session?.active.userId ?? ''
  const identity = useQuery({ queryKey: ['booking-patient', userId], queryFn: () => patientIdentity(userId),
    retry: false, gcTime: 0 })
  return <div className="mx-auto max-w-6xl space-y-5 p-5">
    <nav className="flex justify-between font-semibold text-navy"><Link to="/app/patient">Patient dashboard</Link>
      <button onClick={() => void signOut()}>Sign out</button></nav>
    {identity.isPending ? <p role="status">Loading appointments...</p> :
      !appointments || !identity.data || identity.isError ? <p role="alert">Appointments unavailable. <button onClick={() => void identity.refetch()}>Retry</button></p> :
        <PatientAppointments api={appointments} patientId={identity.data} contextKey={userId}
          mode={data.mode} initialView={book ? 'book' : 'appointments'} />}
  </div>
}
