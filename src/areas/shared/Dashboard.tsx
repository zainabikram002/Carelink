import { useNavigate } from 'react-router-dom'
import { AccessMenuContext } from '../../ui/components/layout'
import { roleHome } from '../../contract/routes'
import { lazy, Suspense, useState } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useSession } from '../../auth/SessionProvider'
import { data } from '../../data'
import { ToastProvider } from '../../ui/components'
import { AdminApp } from '../admin/AdminApp'
import { HospitalApp } from '../hospital/HospitalApp'
import { DProvider } from './dContext'
// A runtime role check alone still leaves Admin chunks in the Portal build.
const LiveAdmin = import.meta.env.MODE === 'portal' ? null :
  lazy(() => import('./LiveAdmin').then(module => ({default:module.LiveAdmin})))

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
  const {session,switchRole,signOut} = useSession()
  const navigate = useNavigate()
  const a = session?.active
  if (!session || !a || !['main_admin','hospital_admin'].includes(a.role)) return null
  const choices = (['hospital_admin','main_admin'] as const).map(role=>{
    const authorised = session.roles.includes(role)
    const href = authorised ? roleHome[role] : '/signin?role='+role
    return {label:role==='hospital_admin'?'Hospital Admin':'CareLink Admin',href,
      current:a.role===role,authorised,select:async()=>{
        if (authorised) await switchRole(role)
        else await signOut()
        navigate(href,{replace:true})
      }}
  })
  return <AccessMenuContext.Provider value={choices}>
    <ScopedDashboard key={JSON.stringify([a.userId,a.role,a.ctxId])} />
  </AccessMenuContext.Provider>
}

// Never reuse an earlier login's query results, dialogs or toast messages.
function ScopedDashboard() {
  const [client] = useState(()=>new QueryClient({defaultOptions:{queries:{retry:false}}}))
  return <QueryClientProvider client={client}><ToastProvider><Suspense fallback={<p role="status">Loading workspace…</p>}>
    {Demo && data.mode === 'mock' ? <Demo /> : LiveAdmin ? <LiveAdmin /> : <p role="alert">Administration access unavailable.</p>}
  </Suspense></ToastProvider></QueryClientProvider>
}
