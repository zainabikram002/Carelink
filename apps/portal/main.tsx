import { lazy } from 'react'
import { Route } from 'react-router-dom'
import { useSession } from '../../src/auth/SessionProvider'
import { AuthFrame, mountSite } from '../../src/areas/shared/SiteShell'
import { portalRoutes, type PortalScreens } from '../../src/areas/shared/PortalRoutes'
import { Landing } from '../../src/areas/public/Landing'
import { Gallery } from '../../src/ui/Gallery'
import { ToastProvider } from '../../src/ui/components'
import { PreEnrollmentPhoneVerification } from '../../src/auth/PreEnrollmentPhoneVerification'
import { DoctorPasswordRecoveryPage } from '../../src/areas/doctor/DoctorPasswordRecovery'

const PatientRegistration = lazy(() =>
  import('../../src/areas/patient/PatientRegistration').then((module) => ({
    default: module.PatientRegistration,
  })),
)
const PatientWorkspace = lazy(() =>
  import('../../src/areas/patient/PatientWorkspace').then((module) => ({ default: module.PatientWorkspace })),
)
const LaboratoryPortal = lazy(() =>
  import('../../src/areas/lab/LaboratoryPortal').then((module) => ({ default: module.LaboratoryPortal })),
)

const Doctor = lazy(() => import('../../src/areas/doctor/DoctorPortal'))
const Registration = lazy(() =>
  import('../../src/areas/doctor/PortalEntry').then((m) => ({ default: m.Registration })),
)
const Booking = lazy(() => import('../../src/areas/doctor/PortalEntry').then((m) => ({ default: m.Booking })))
const portalScreens: PortalScreens = {
  patientRegistration: (
    <AuthFrame>
      <PatientRegistration />
    </AuthFrame>
  ),
  doctorRegistration: (
    <AuthFrame>
      <Registration />
    </AuthFrame>
  ),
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

mountSite(
  'portal',
  <>
    <Route path="/" element={<Landing />} />
    {import.meta.env.VITE_PATIENT_SMS_READY === 'true' && <Route path="/verify-phone" element={<AuthFrame><PreEnrollmentPhoneVerification /></AuthFrame>} />}
    <Route path="/recover/doctor" element={<AuthFrame><DoctorPasswordRecoveryPage /></AuthFrame>} />
    {import.meta.env.DEV && (
      <Route
        path="/ui/gallery"
        element={
          <ToastProvider>
            <Gallery />
          </ToastProvider>
        }
      />
    )}
    {portalRoutes(portalScreens)}
  </>,
)
