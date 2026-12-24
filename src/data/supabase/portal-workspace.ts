import { createPatientOverview } from './b-patient-overview'
import { createBookingBackend } from '../../areas/booking/backend/rpc'
import { controlledPatientEnrollment } from './controlled-patient-enrollment'
import { patientContinuation, patientEnrollmentIdentity } from './a-patient-continuation'
import type { Api } from '../../contract/api'
import { pendingD } from '../pending'
import { supabaseA } from './a'
import { readPatientAccessActivity } from './a-patient-activity'
import { supabaseDoctorEnrollment } from './a-enrollment'
import { readChartRevision, watchChartSignals } from './chart-signals'
import { clientFor, controlledPatientAuthClientFor, doctorEnrollmentAuthClientFor, doctorPasswordRecoveryClientFor, preEnrollmentAuthClientFor, watchLoginRemoval } from './client'
import { supabasePreEnrollmentPhoneAuth } from './pre-enrollment-phone'
import { supabaseB, type SupabaseBWithRecordAttachments } from './b'
import { createSupabaseBEmergencyReads } from './b-emergency'
import { clinicalTransport, supabaseC } from './c'
import { supabaseD } from './d'
import { createDoctorReportAttachmentTransport } from '../../areas/doctor/backend/report-file-transport'
import { doctorPasswordRecovery } from './doctor-password-recovery'

export function createPortalWorkspace(url?: string, anonKey?: string) {
  const site = 'portal' as const
  const client = clientFor(site, url, anonKey)
  const core = supabaseA(client, site)
  const b = supabaseB(client)
  const api: Api = { ...core.api, ...b, ...supabaseC(client), ...supabaseD(client) }
  api.admin = { ...pendingD.admin }
  api.patient.getAccessActivity = readPatientAccessActivity(client)
  const incoming = (b.patient as SupabaseBWithRecordAttachments['patient']).listIncomingReports
  if (incoming) api.patient.getOverview = createPatientOverview(api, incoming, createBookingBackend(core.bookingRpc))
  const enrollment = supabaseDoctorEnrollment(doctorEnrollmentAuthClientFor(url, anonKey), site)
  return {
    ...core,
    api,
    createControlledPatientEnrollment: (id: string) => controlledPatientEnrollment(controlledPatientAuthClientFor(url, anonKey), id),
    createDoctorPasswordRecovery: (allowedUserId: string) => doctorPasswordRecovery(
      doctorPasswordRecoveryClientFor(url, anonKey), allowedUserId),
    preEnrollmentPhoneAuth: supabasePreEnrollmentPhoneAuth(preEnrollmentAuthClientFor(url, anonKey)),
    doctorEnrollment: { ...enrollment, getContext: enrollment.continueConfirmed },
    continuePatientEnrollment: patientContinuation(client, site, import.meta.env.VITE_B_CONTROLLED_PATIENT_ENROLLMENT_USER_ID),
    getPatientEnrollmentIdentity: patientEnrollmentIdentity(client, site, import.meta.env.VITE_B_CONTROLLED_PATIENT_ENROLLMENT_USER_ID),
    emergencyReads: createSupabaseBEmergencyReads(client),
    watchChartSignals: watchChartSignals(client),
    readChartRevision: readChartRevision(client),
    clinicalRpc: clinicalTransport(client),
    async aiPresentationOrder(task: string): Promise<unknown> {
      const reply = await client().functions.invoke('b-ai-insights', {body:{version:3,task}})
      if(reply.error) throw Error('AI_UNAVAILABLE')
      return reply.data
    },
    doctorReportTransport: createDoctorReportAttachmentTransport(client),
    hospitalEmergencyUpdates: undefined,
    watchEmergencies: undefined,
    directory: undefined,
    adminQueue: undefined,
    watchLoginRemoval: (clear: () => void) => watchLoginRemoval(site, clear),
  }
}
