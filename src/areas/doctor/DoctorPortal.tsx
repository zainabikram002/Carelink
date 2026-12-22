import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { useSession } from '../../auth/SessionProvider'
import { api, data, mockBooking } from '../../data'
import { appointments, practiceDirectory, type Practice } from '../../data/c-portal'
import type { RoleContext, Workplace } from '../../contract/types'
import { DoctorWorkspaceNav, type DoctorNavKey } from './components/DoctorWorkspaceNav'
import { DoctorDashboard, DoctorSchedule } from './pages/DoctorPages'
import type { DoctorDashboardProps } from './index'
import { DoctorProfessionalProfile } from './pages/DoctorProfile'
import { DoctorAvailability } from './pages/Availability'
import { cancelDoctorVisit, visitTime } from './schedule'
import { AppointmentChart } from './AppointmentChart'
import { appointmentAccessWindow } from './access-window'
import { createScopedAppointmentNotifications } from './backend/scoped-notifications'
import { DoctorNotificationBell, DoctorNotifications, useDoctorNotifications, type NotificationState } from './pages/Notifications'
import { unreadCount, type DoctorNotificationPort } from './notifications'

const paths = { overview: '', schedule: '/schedule', patients: '/patients', clinical: '/patients',
  emergency: '/emergency', profile: '/profile', clinic: '/clinic', availability: '/clinic' }
const home = '/app/doctor'
const button = 'rounded-control border border-line bg-white px-3 py-2 font-semibold text-navy hover:bg-ice'

export default function DoctorPortal({ view }: { view: DoctorNavKey }) {
  const { session, signOut, switchRole } = useSession()
  const navigate = useNavigate()
  const actor = session?.active
  const [params] = useSearchParams()
  const currentView: DoctorNavKey = params.get('inbox') === '1' ? 'notifications' : view
  const ctxType = actor?.ctxType
  const ctxId = actor?.ctxId
  const userId = actor?.userId
  const role = actor?.role
  const status = actor?.accountStatus
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const directory = useQuery({ queryKey: ['practice-directory', actor?.userId],
    queryFn: () => practiceDirectory(actor!.userId), enabled: actor?.role === 'doctor', retry: false, gcTime: 0 })
  const places = directory.data?.locations ?? []
  const selected = places.find(p => p.id === ctxId && p.type === ctxType)
  const ctx = ctxId && (ctxType === 'hospital' || ctxType === 'clinic')
    ? { type: ctxType, id: ctxId } : undefined
  const enabled = !!ctx && !busy && role === 'doctor' && status === 'active' &&
    (data.mode !== 'mock' || !!selected && !directory.isError)
  const contextKey = JSON.stringify([userId, role, ctxType, ctxId, status])
  const notificationPort = useMemo(() => {
    if (!enabled || !userId || !ctxId || (ctxType !== 'hospital' && ctxType !== 'clinic') || !appointments) return undefined
    const inbox = data.mode === 'mock' ? mockBooking?.doctorNotifications : api.notifications
    return inbox ? createScopedAppointmentNotifications(api.auth, appointments, inbox, userId, { type: ctxType, id: ctxId }) : undefined
  }, [enabled, userId, ctxType, ctxId])
  const notifications = useDoctorNotifications(currentView === 'clinical' ? undefined : notificationPort, contextKey)
  if (actor?.role !== 'doctor') return null
  async function choose(p: Practice) {
    setBusy(true)
    setFailed(false)
    try {
      await switchRole('doctor', { type: p.type, id: p.id })
      navigate(home)
    } catch { setFailed(true) } finally { setBusy(false) }
  }
  return <section className="mx-auto max-w-7xl space-y-5 p-4 text-ink md:p-7">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="font-display text-xl font-bold text-navy">Doctor</h1>
        <p className="text-sm text-muted">{data.mode === 'mock' ? 'Mock mode · Signed in' : 'Signed in'}</p></div>
      <div className="flex items-center gap-2">
        {notificationPort && <DoctorNotificationBell state={notifications.state} onOpen={() => navigate(home + '?inbox=1')} />}
        <button className={button} onClick={() => void signOut()}>Sign out</button>
      </div>
    </header>
    <div className="grid gap-5 md:grid-cols-[220px_minmax(0,1fr)]">
      <DoctorWorkspaceNav active={currentView} clinicRegistered={places.some(p => p.type === 'clinic') || ctx?.type === 'clinic'}
        onNavigate={key => { if (key in paths) navigate(home + paths[key as keyof typeof paths]) }} />
      <div className="min-w-0 space-y-5">
        {directory.isPending ? <p role="status">Checking workplaces...</p> : directory.isError ?
          <button className={button} onClick={() => void directory.refetch()}>Retry workplace check</button> :
          <section className="space-y-3 rounded-card border border-line bg-white p-5">
            <h2 className="font-bold text-navy">Active workplace</h2>
            {places.length > 0 ? <div className="flex flex-wrap gap-2">{places.map(p =>
              <button key={p.id} className={button} disabled={busy || p.id === selected?.id}
                aria-pressed={selected?.id === p.id} onClick={() => void choose(p)}>{p.name}</button>)}</div> :
              <p>{ctx ? 'Using your signed-in workplace.' : 'No verified workplace is available for selection.'}</p>}
            {failed && <p role="alert">Unable to switch workplace. Check your approval status.</p>}
          </section>}
        {currentView === 'emergency' ? <section><h2 className="font-bold">Emergency access</h2>
          <p>Unavailable until identity matching and authorized emergency reads are connected.</p></section> :
        currentView === 'profile' ? directory.data ?
          <DoctorProfessionalProfile mode="mock" api={directory.data.profile} contextKey={actor.userId} view="profile" /> :
          <p>Professional profile unavailable until verified provider reads are connected.</p> :
        !ctx || !enabled ?
          <p>Choose an approved workplace to view your schedule and patients.</p> :
          <WorkplaceView key={JSON.stringify([actor.userId, ctx.type, ctx.id, currentView])} actor={actor} ctx={ctx}
            doctorId={directory.data?.doctor.id} workplace={selected?.name ?? 'your active workplace'} view={currentView}
            notificationPort={notificationPort} notificationState={notifications.state} refreshNotifications={notifications.refresh} />}
      </div>
    </div>
  </section>
}

function WorkplaceView({ actor, ctx, doctorId, workplace, view, notificationPort, notificationState, refreshNotifications }: {
  actor: RoleContext; ctx: Workplace; doctorId?: string; workplace: string; view: DoctorNavKey
  notificationPort?: DoctorNotificationPort; notificationState: NotificationState; refreshNotifications: () => void
}) {
  const navigate = useNavigate()
  const { id } = useParams()
  const [params] = useSearchParams()
  const backend = appointments
  const query = useQuery({
    queryKey: ['doctor-schedule', actor.userId, ctx.type, ctx.id], gcTime: 0, retry: false,
    refetchInterval: view === 'clinical' ? false : 15000, refetchIntervalInBackground: false,
    queryFn: async () => {
      if (!backend) throw new Error('Booking unavailable')
      const rows = await backend.listAppointments()
      if (rows.some(r => r.locationId !== ctx.id || (doctorId && r.doctorId !== doctorId))) throw new Error('Scope changed')
      return rows
    },
  })
  if (!backend || query.isError) return <p role="alert">Visits unavailable. <button onClick={() => void query.refetch()}>Retry</button></p>
  if (query.isPending) return <p role="status">Loading visits...</p>
  const rows = query.data
  const now = Date.now()
  if (view === 'clinic') return ctx.type === 'clinic' && doctorId ?
    <DoctorAvailability api={backend} contextKey={actor.userId + ctx.id} doctorId={doctorId}
      locationId={ctx.id} locationKind="clinic" locationName={workplace} eligible mode={data.mode} /> :
    <p>Select your approved private clinic to edit availability.</p>
  if (view === 'patients' || view === 'clinical') {
    const eligible = rows.filter(r => appointmentAccessWindow(r.status, r.startsAt, now)).sort((a,b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))
    if (view === 'clinical') {
      const visit = eligible.find(r => r.id === id)
      return visit ? <AppointmentChart key={JSON.stringify([visit.id, visit.patientId])} visit={visit} ctx={ctx} userId={actor.userId}
        back={() => navigate(home + '/patients')} /> : <p role="alert">No eligible appointment at this workplace.</p>
    }
    return <section className="space-y-3 rounded-card border border-line bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-xl font-bold text-navy">My patients</h2>
        <button className={button} onClick={() => void query.refetch()}>Refresh</button></div>
      <p className="text-sm text-muted">Appointments in the current access window at {workplace}. Each chart requires a separate authorized request.</p>
      {!eligible.length && <p>No appointments in the current access window.</p>}
      {eligible.map(r => <article key={r.id} className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-line p-3">
        <div><h3 className="font-semibold text-navy">Appointment · {r.id.slice(-8)}</h3>
          <p className="text-sm">{visitTime.format(new Date(r.startsAt))} PKT · {r.visitType}</p></div>
        <Link className={button} to={home + '/patients/' + encodeURIComponent(r.id)}>Request chart access</Link>
      </article>)}</section>
  }
  const visits = rows.map(r => ({
    id: r.id, patientLabel: 'Appointment · ' + r.id.slice(-8), visitType: r.visitType, startsAt: r.startsAt,
    status: r.status, canRecordOutcome: r.status === 'booked' && Date.parse(r.startsAt) <= now,
  }))
  if (view === 'notifications') return notificationPort ?
    <DoctorNotifications port={notificationPort} state={notificationState} refresh={refreshNotifications}
      visits={visits} openSchedule={id => navigate(home + '/schedule' + (id ? '?visit=' + encodeURIComponent(id) : ''))} /> :
    <p role="alert">Notifications unavailable at this workplace.</p>
  const props: DoctorDashboardProps = {
    state: { kind: 'ready', day: { contextId: ctx.id, greeting: 'Your workspace', workplace,
      now: new Date(now).toISOString(), availableSlotsToday: 0, visits } },
    navigate: screen => navigate(home + (screen === 'schedule' ? '/schedule' : screen === 'patients' ? '/patients' : screen === 'notifications' ? '?inbox=1' : '')),
    notificationCount: notificationState.kind === 'ready' ? unreadCount(notificationState.rows) : undefined,
    focusAppointmentId: params.get('visit') ?? undefined,
    openChart: id => {
      const visit = rows.find(r => r.id === id)
      if (visit && appointmentAccessWindow(visit.status, visit.startsAt, Date.now())) {
        navigate(home + '/patients/' + encodeURIComponent(visit.id))
      } else void query.refetch()
    },
    retry: async () => !(await query.refetch()).isError, canEditClinic: ctx.type === 'clinic',
    recordOutcome: async (visitId, outcome) => {
      const result = await backend.setAppointmentOutcome(visitId, outcome)
      if (result.id !== visitId || result.status !== outcome) throw new Error('Outcome not confirmed')
      await query.refetch()
      refreshNotifications()
    },
    cancelAppointment: async (visitId, reason) => {
      await cancelDoctorVisit(backend, visitId, reason)
      await query.refetch()
      refreshNotifications()
    },
  }
  return view === 'schedule' ? <DoctorSchedule {...props} /> : <DoctorDashboard {...props} />
}
