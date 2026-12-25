import type { Api } from '../contract/api'
import type { Site } from '../contract/enums'
import type { OrgType } from '../contract/types'
import { ApiError } from '../contract/errors'
import { dataConfig } from './config'
import { doctorEmergencyActions } from './doctor-emergency'

const url = import.meta.env.VITE_SUPABASE_URL
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY
export const data = dataConfig({
  VITE_DATA_MODE: import.meta.env.VITE_DATA_MODE,
  VITE_SUPABASE_URL: url,
  VITE_SUPABASE_ANON_KEY: anonKey,
}, import.meta.env.DEV)

export const site: Site = import.meta.env.MODE === 'admin' ? 'admin' : 'portal'

const workspace = import.meta.env.DEV && data.mode === 'mock'
  ? (await import('./mock')).createMockWorkspace(site, typeof window === 'undefined' ? undefined : window.sessionStorage)
  : null

// Vite builds each site with a distinct MODE. Keep Portal-only B/C/chart and
// doctor evidence adapters out of the Administration production graph.
const live = workspace ? null : import.meta.env.MODE === 'admin'
  ? (await import('./supabase/admin-workspace')).createAdminWorkspace(url, anonKey)
  : (await import('./supabase/portal-workspace')).createPortalWorkspace(url, anonKey)
export const demo = workspace?.demo
export const hospitalEmergencyUpdates = site === 'admin' ? live?.hospitalEmergencyUpdates : undefined
export const localSetup = !!(import.meta.env.DEV && import.meta.env.VITE_LOCAL_MAILPIT === 'true' &&
  live && data.configured && url && ['localhost', '127.0.0.1'].includes(new URL(url).hostname))
export async function inviteStaff(orgType: OrgType, orgId: string, email: string) {
  if (!localSetup || !live || site !== 'admin') throw new ApiError('FORBIDDEN')
  await live.inviteStaff(orgType, orgId, email)
}
export const api: Api = workspace?.api ?? live!.api
export const preEnrollmentPhoneAuth = site === 'portal' && data.mode === 'supabase' && data.configured
  ? live?.preEnrollmentPhoneAuth
  : undefined
export { PreEnrollmentPhoneAuthError } from './supabase/pre-enrollment-phone'
export const createControlledPatientEnrollment = site === 'portal' && data.mode === 'supabase' && data.configured
  ? live?.createControlledPatientEnrollment
  : undefined
const doctorRecoveryUserId = import.meta.env.VITE_C_DOCTOR_RECOVERY_USER_ID?.trim() ?? ''
export const createDoctorPasswordRecovery = site === 'portal' && data.mode === 'supabase' && data.configured &&
  /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(doctorRecoveryUserId)
  ? typeof live?.createDoctorPasswordRecovery === 'function'
    ? () => live.createDoctorPasswordRecovery(doctorRecoveryUserId)
    : undefined
  : undefined
export const watchLoginRemoval = live?.watchLoginRemoval
// Login activity never renews a doctor's separate patient-access session.
export const refreshLogin = async () => demo ? demo.touch() : live!.refreshLogin()

// Compose with the C route adapters only after the team handoff.
export const mockBooking = workspace?.booking
export const watchChartSignals = live?.watchChartSignals
export const readChartRevision = live?.readChartRevision
export const clinicalRpc = live?.clinicalRpc
export const aiPresentationOrder = site === 'portal' && import.meta.env.VITE_CARELINK_AI_HOSTED_ENABLED === 'true' && data.configured ? live?.aiPresentationOrder : undefined
export const doctorReportTransport = site === 'portal' ? live?.doctorReportTransport : undefined
export type { ControlledPatientEnrollment } from './supabase/controlled-patient-enrollment'
export type { GetClient } from './supabase/client'
export const bookingRpc = live?.bookingRpc
export const completeDoctorEnrollment = site === 'portal' ? live?.doctorEnrollment?.complete : undefined
// A-owned trusted registration service is composed only in the Portal bundle.
export const doctorEnrollment = site === 'portal' ? live?.doctorEnrollment : undefined
export type { AdultPatientEnrollment } from './supabase/a-patient-continuation'
export const continuePatientEnrollment = site === 'portal' ? live?.continuePatientEnrollment : undefined
export const getPatientEnrollmentIdentity = site === 'portal' ? live?.getPatientEnrollmentIdentity : undefined
// Action-bound Main Admin operations remain Admin-site only; passwords flow through a-login-guard.
export const adminOperations = site === 'admin' ? live?.adminOperations : undefined

// Proposed A/C helpers. Mock and admin workspaces do not offer clinical access.
export const emergencyAccess = site === 'portal' ? live?.emergency : undefined
export const emergencyReads = site === 'portal' ? live?.emergencyReads : undefined
export function createDoctorEmergencyActions(requestPassword: () => Promise<string | null>) {
  if (!emergencyAccess) throw new ApiError('FORBIDDEN')
  return doctorEmergencyActions(api, emergencyAccess, requestPassword)
}

// Proposed A/D integration helper. Never persist or forward the password to the status RPC.
export async function suspendAccount(userId: string, reason: string, password: string) {
  if (!live || site !== 'admin') throw new ApiError('FORBIDDEN')
  if (!reason.trim() || reason.length > 1000) throw new ApiError('VALIDATION_FAILED')
  await live.confirmSuspension(userId, password)
  await api.verification.setAccountStatus(userId, 'suspended', reason)
}
export const listAdminQueue = live?.adminQueue
export const listDirectory = live?.directory
export type { QueueRow, DirectoryEntry, Section } from './supabase/d'
export const watchEmergencies = live?.watchEmergencies
