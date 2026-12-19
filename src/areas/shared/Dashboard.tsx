import { lazy, Suspense, useState } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useSession } from '../../auth/SessionProvider'
import { data } from '../../data'
import { ToastProvider } from '../../ui/components'
import { AdminApp } from '../admin/AdminApp'
import { HospitalApp } from '../hospital/HospitalApp'
import { DProvider } from './dContext'
import { LiveAdmin } from './LiveAdmin'

const Demo = import.meta.env.DEV ? lazy(async () => {
  const { dMock } = await import('../../data/mock/dashboards')
  const { createFixtures } = await import('../../data/mock/fixtures')
  const { hospitals } = createFixtures()
  return { default: function DemoDashboard() {
    const { session, signOut } = useSession()
    const a = session?.active
    if (!a || (a.role !== 'hospital_admin' && a.role !== 'main_admin')) return null
    const hospital = hospitals.find(h => h.id === a.ctxId)
    if (a.role === 'hospital_admin' && !hospital) return <p>Hospital unavailable</p>
    return <DProvider key={a.userId + a.ctxId} value={{ api: dMock, isMock: true,
      actor: { userId: a.userId, role: a.role, hospitalId: hospital?.id },
      hospitalName: hospital?.name, userName: hospital ? hospital.name + ' Admin' : 'CareLink Admin',
      onSignOut: () => void signOut() }}>
      <div className="bg-navy text-white text-center py-1 text-sm">Mock mode · Signed in</div>
      {hospital ? <HospitalApp /> : <AdminApp />}
    </DProvider>
  }}
}) : null

export function Dashboard() {
  const {session} = useSession()
  const a = session?.active
  if (!a || !['main_admin','hospital_admin'].includes(a.role)) return null
  return <ScopedDashboard key={JSON.stringify([a.userId,a.role,a.ctxId])} />
}

// Never reuse an earlier login's query results, dialogs or toast messages.
function ScopedDashboard() {
  const [client] = useState(()=>new QueryClient({defaultOptions:{queries:{retry:false}}}))
  return <QueryClientProvider client={client}><ToastProvider><Suspense fallback={<p role="status">Loading workspace…</p>}>
    {Demo && data.mode === 'mock' ? <Demo /> : <LiveAdmin />}
  </Suspense></ToastProvider></QueryClientProvider>
}
