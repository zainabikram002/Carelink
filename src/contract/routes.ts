import type { Site, UserRole } from './enums'

export const roleHome = {
  patient: '/app/patient',
  doctor: '/app/doctor',
  lab_staff: '/lab',
  hospital_admin: '/hospital',
  main_admin: '/admin',
} as const satisfies Record<UserRole, string>

export const publicRoutes = {
  portal: ['/', '/signin', '/signup/patient', '/signup/doctor'],
  admin: ['/', '/signin'],
} as const satisfies Record<Site, readonly string[]>
