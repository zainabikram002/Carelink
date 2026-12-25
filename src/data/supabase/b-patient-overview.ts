import type { Api } from '../../contract/api'
import type { PatientOverview } from '../../contract/types'
import type { LabSubmissionDetail } from '../b-mock'
import type { BookingBackend } from '../../areas/booking/backend/rpc'

// Compose only existing patient-scoped reads. Every endpoint still enforces
// the authenticated role and ownership; no caller-selected patient is accepted.
export function createPatientOverview(
  api: Pick<Api, 'patient' | 'clinical' | 'notifications'>,
  incoming: () => Promise<LabSubmissionDetail[]>,
  booking: Pick<BookingBackend, 'listAppointments'>,
): () => Promise<PatientOverview> {
  return async () => {
    const profile = await api.patient.getProfile()
    const [health, prescribed, reports, appointments, activity, notifications] = await Promise.all([
      api.patient.getHealthProfile(),
      api.clinical.getActiveMedications(profile.id),
      incoming(),
      booking.listAppointments(),
      api.patient.getAccessActivity(),
      api.notifications.list(),
    ])
    const now = Date.now()
    const nextAppointment = appointments
      .filter(row => row.patientId === profile.id && row.status === 'booked' && Date.parse(row.startsAt) >= now)
      .sort((a,b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))[0] ?? null
    return {
      profile, bloodGroup: health.bloodGroup,
      medications: [...health.medications, ...prescribed],
      pendingReports: reports.filter(row => row.patientId === profile.id && row.status === 'pending_patient').length,
      nextAppointment: nextAppointment ? {
        id: nextAppointment.id, slotId: nextAppointment.slotId,
        patientId: nextAppointment.patientId, status: nextAppointment.status,
      } : null,
      recentActivity: activity.slice(0, 2),
      unread: notifications.filter(row => row.readAt === null).length,
    }
  }
}
