import { Suspense, type ReactElement } from 'react'
import { Route } from 'react-router-dom'
import { RequireRole } from '../../auth/RequireRole'
import { roleHome } from '../../contract/routes'

// Integration supplies elements with each owner's typed props. No cross-branch imports.
const paths = {
  patientRegistration: ['/signup/patient', null],
  doctorRegistration: ['/signup/doctor', null],
  patient: [roleHome.patient + '/*', 'patient'],
  appointments: [roleHome.patient + '/appointments', 'patient'],
  booking: ['/app/book/*', 'patient'],
  laboratory: [roleHome.lab_staff + '/*', 'lab_staff'],
  doctor: [roleHome.doctor, 'doctor'],
  schedule: [roleHome.doctor + '/schedule', 'doctor'],
  patients: [roleHome.doctor + '/patients', 'doctor'],
  clinical: [roleHome.doctor + '/patients/:id', 'doctor'],
  emergency: [roleHome.doctor + '/emergency', 'doctor'],
  profile: [roleHome.doctor + '/profile', 'doctor'],
  clinic: [roleHome.doctor + '/clinic', 'doctor'],
} as const

export type PortalScreens = Record<keyof typeof paths, ReactElement>

// Call under the Portal's existing Routes after the feature PRs replace placeholders.
export function portalRoutes(screens: PortalScreens) {
  return (Object.keys(paths) as (keyof PortalScreens)[]).map(key=>{
    const [path,role] = paths[key]
    const screen = <Suspense fallback={<p role="status">Loading workspace…</p>}>{screens[key]}</Suspense>
    return <Route key={key} path={path} element={role
      ? <RequireRole roles={[role]}>{screen}</RequireRole>
      : screen}/>
  })
}
