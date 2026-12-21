import { useNavigate, Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { useSession } from '../../auth/SessionProvider'
import { data } from '../../data'
import { appointments, demoHospitals, patientIdentity } from '../../data/c-portal'
import { PatientAppointments } from '../booking'
import { DoctorOnboarding } from './pages/DoctorOnboarding'
import { createDoctorRegistration } from './backend/onboarding-port'

export function Registration() {
  const navigate = useNavigate()
  const hospitals = useQuery({ queryKey: ['doctor-signup-directory'], queryFn: demoHospitals,
    enabled: data.mode === 'mock', retry: false })
  if (data.mode !== 'mock') return <section className="auth-message"><h1>Doctor registration</h1>
    <p>Registration is unavailable until private evidence verification is connected.</p>
    <Link to="/signin?role=doctor">Doctor sign in</Link></section>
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
