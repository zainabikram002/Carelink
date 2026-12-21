import { lazy, StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter, Link, Route, Routes } from 'react-router-dom'
import { Plus } from 'lucide-react'
import { siteRoles, type Site } from '../contract/enums'
import { roleHome } from '../contract/routes'
import { site } from '../data'
import copy from '../i18n/en.json'
import { SessionProvider } from './SessionProvider'
import { SignIn, Unavailable } from './SignIn'
import { RequireRole, SignedIn } from './RequireRole'
import { portalRoutes, type PortalScreens } from '../areas/shared/PortalRoutes'
import { Dashboard } from '../areas/shared/Dashboard'
import { Landing } from '../areas/public/Landing'
import { Gallery } from '../ui/Gallery'
import { ToastProvider } from '../ui/components'
import { Outlet } from 'react-router-dom'
import '../base.css'
import './auth.css'

// Replace these elements as each owner's screens become available.
// SignedIn keeps A's session switcher and logout available on pending routes.
const pending = <SignedIn />
const Doctor = lazy(() => import('../areas/doctor/DoctorPortal'))
const Registration = lazy(() => import('../areas/doctor/PortalEntry').then(m => ({ default: m.Registration })))
const Booking = lazy(() => import('../areas/doctor/PortalEntry').then(m => ({ default: m.Booking })))
const portalScreens: PortalScreens = {
  patientRegistration: <SignIn signup="patient" />,
  doctorRegistration: <Registration />,
  patient: pending,
  appointments: <Booking book={false} />,
  booking: <Booking book />,
  laboratory: pending,
  doctor: <Doctor view="overview" />,
  schedule: <Doctor view="schedule" />,
  patients: <Doctor view="patients" />,
  clinical: <Doctor view="clinical" />,
  emergency: <Doctor view="emergency" />,
  profile: <Doctor view="profile" />,
  clinic: <Doctor view="clinic" />,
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
            <Route element={
        <div className="auth-page">
          <header className="auth-header">
            <Link to="/" className="flex items-center gap-2 font-display text-2xl font-extrabold tracking-tight">
              <Plus aria-hidden className="size-[34px] rounded-[10px] bg-navy p-1.5 text-ice" strokeWidth={4} />
              {site === 'admin' ? copy.admin : 'CareLink'}
            </Link>
            <span className="text-xs font-medium text-slate-600">{copy.demo}</span>
          </header>
          <main>
            <Outlet />
          </main>
        </div>}>
                {site === 'admin' && <Route path="/" element={<SignIn />} />}
                <Route path="/signin" element={<SignIn />} />
                {site === 'portal' && portalRoutes(portalScreens)}
                <Route path="*" element={<Unavailable />} />
            </Route>
          </Routes>
        </SessionProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>)
}
