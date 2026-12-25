import { lazy, StrictMode, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter, Link, Route, Routes } from 'react-router-dom'
import { Plus } from 'lucide-react'
import { siteRoles, type Site } from '../contract/enums'
import { roleHome } from '../contract/routes'
import { data, site } from '../data'
import copy from '../i18n/en.json'
import { SessionProvider, useSession } from './SessionProvider'
import { SignIn, Unavailable } from './SignIn'
import { RequireRole } from './RequireRole'
import { portalRoutes, type PortalScreens } from '../areas/shared/PortalRoutes'
import { Dashboard } from '../areas/shared/Dashboard'
import { Landing } from '../areas/public/Landing'
import { Gallery } from '../ui/Gallery'
import { ToastProvider } from '../ui/components'
import '../base.css'
import './auth.css'

const PatientRegistration = lazy(() => import('../areas/patient/PatientRegistration').then(module => ({ default: module.PatientRegistration })))
const PatientWorkspace = lazy(() => import('../areas/patient/PatientWorkspace').then(module => ({ default: module.PatientWorkspace })))
const LaboratoryPortal = lazy(() => import('../areas/lab/LaboratoryPortal').then(module => ({ default: module.LaboratoryPortal })))

const Doctor = lazy(() => import('../areas/doctor/DoctorPortal'))
const Registration = lazy(() => import('../areas/doctor/PortalEntry').then(m => ({ default: m.Registration })))
const Booking = lazy(() => import('../areas/doctor/PortalEntry').then(m => ({ default: m.Booking })))
const portalScreens: PortalScreens = {
  patientRegistration: <AuthFrame><PatientRegistration /></AuthFrame>,
  doctorRegistration: <AuthFrame><Registration /></AuthFrame>,
  patient: <PatientWorkspaceRoute />,
  appointments: <Booking book={false} />,
  booking: <Booking book />,
  laboratory: <LaboratoryRoute />,
  doctor: <Doctor view="overview" />,
  schedule: <Doctor view="schedule" />,
  patients: <Doctor view="patients" />,
  clinical: <Doctor view="clinical" />,
  emergency: <Doctor view="emergency" />,
  profile: <Doctor view="profile" />,
  clinic: <Doctor view="clinic" />,
}

function PatientWorkspaceRoute() {
  const { signOut } = useSession()
  return <PatientWorkspace onSignOut={signOut} />
}

function LaboratoryRoute() {
  const { signOut } = useSession()
  return <LaboratoryPortal onSignOut={signOut} />
}

function AuthFrame({ children }: { children: ReactNode }) {
  return <div className="auth-page">
    <header className="auth-header">
      <Link to="/" className="flex items-center gap-2 font-display text-2xl font-extrabold tracking-tight">
        <Plus aria-hidden className="size-[34px] rounded-[10px] bg-navy p-1.5 text-ice" strokeWidth={4} />
        {site === 'admin' ? copy.admin : 'CareLink'}
      </Link>
      {import.meta.env.DEV && data.mode === 'mock' && <span className="text-xs font-medium text-slate-600">{copy.demo}</span>}
    </header>
    {children}
  </div>
}

export function mountAccess(expected: Site) {
  const root = document.getElementById('root')
  if (!root || expected !== site) throw new Error('Unexpected site configuration')
  const queryClient = new QueryClient()

  createRoot(root).render(<StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <SessionProvider>
          <Routes>
            {site === 'portal' && <Route path="/" element={<Landing />} />}
            {import.meta.env.DEV && site === 'portal' && <Route path="/ui/gallery" element={<ToastProvider><Gallery /></ToastProvider>} />}
            {site === 'admin' && siteRoles[site].map(role => <Route key={role} path={roleHome[role] + '/*'}
              element={<RequireRole roles={[role]}><Dashboard /></RequireRole>} />)}
            {site === 'admin' && <Route path="/" element={<AuthFrame><SignIn /></AuthFrame>} />}
            <Route path="/signin" element={<AuthFrame><SignIn /></AuthFrame>} />
            {site === 'portal' && portalRoutes(portalScreens)}
            <Route path="*" element={<AuthFrame><Unavailable /></AuthFrame>} />
          </Routes>
        </SessionProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>)
}
