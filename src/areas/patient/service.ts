import { ApiError } from '../../contract/errors'
import type { ModuleB } from '../../contract/api'
import type { LabSubmission, Notification, TimelineFilters, UUID } from '../../contract/types'
import type { PatientRegistration, Contact } from '../../contract/types'
import type { PatientAccountExport } from './account-export'
import { assertGuardianRegistrationAvailable } from './registration-validation'
import { api, data } from '../../data'
import type { LabSubmissionDetail, PatientConsentItem, PatientRecordAttachment, TimelineFilterOptions } from '../../data/b-mock'

export type { LabSubmissionDetail, PatientConsentItem, PatientRecordAttachment, TimelineFilterOptions } from '../../data/b-mock'

async function mockModuleB() {
  if (!import.meta.env.DEV || data.mode !== 'mock') return undefined
  const { privateBExtras } = await import('../../data/b-mock')
  return privateBExtras()
}

export function isPatientMockMode(): boolean {
  return data.mode === 'mock'
}

export function patientNotificationTarget(notification: Notification) {
  if (notification.entityType === 'lab_submission') return `/app/patient/incoming#${encodeURIComponent(notification.entityId)}`
  if (notification.entityType === 'medical_record') return `/app/patient/records#${encodeURIComponent(notification.entityId)}`
  return `/app/patient/activity#${encodeURIComponent(notification.entityId)}`
}

export function filterLaboratoryNotifications(items: readonly Notification[]): Notification[] {
  return items.filter(item => item.entityType === 'lab_submission')
}

export const patientService = {
  async register(payload: PatientRegistration, guardian?: Contact) {
    assertGuardianRegistrationAvailable(data.mode, Boolean(guardian))
    if (guardian && data.mode === 'mock') {
      const mock = await mockModuleB()
      if (mock) return mock.patient.registerMinor({ ...payload, guardian })
    }
    return api.patient.registerPatient(payload)
  },
  profile: async () => api.patient.getProfile(),
  overview: async () => api.patient.getOverview(),
  healthProfile: async () => api.patient.getHealthProfile(),
  activity: async () => api.patient.getAccessActivity(),
  timeline: async (filters: TimelineFilters = {}, page = 1) => api.records.listTimeline(filters, page),
  async timelineFilterOptions(): Promise<TimelineFilterOptions | null> {
    const mock = await mockModuleB()
    if (mock) return mock.patient.timelineFilterOptions()
    const records = api.records as ModuleB['records'] & {
      listTimelineFilterOptions?: () => Promise<TimelineFilterOptions>
    }
    return records.listTimelineFilterOptions ? records.listTimelineFilterOptions() : null
  },
  async consentHistory(): Promise<PatientConsentItem[] | null> {
    return (await mockModuleB())?.patient.listConsentHistory() ?? null
  },
  record: async (id: UUID) => api.records.getRecord(id),
  async recordAttachments(recordId: UUID): Promise<PatientRecordAttachment[]> {
    const mock = await mockModuleB()
    if (mock) return mock.patient.listAttachments(recordId)
    const records = api.records as ModuleB['records'] & {
      listAttachments?: (id: UUID) => Promise<PatientRecordAttachment[]>
    }
    if (records.listAttachments) return records.listAttachments(recordId)
    throw new Error('B_RECORD_ATTACHMENT_LOOKUP_NOT_WIRED')
  },
  signedFileUrl: async (attachmentId: UUID) => api.records.getSignedFileUrl(attachmentId),
  setVisibility: async (id: UUID, visibility: 'shared' | 'private') => api.records.setRecordVisibility(id, visibility),
  quarantineRecord: async (id: UUID, reason: string) => api.records.quarantineRecord(id, reason),
  requestCorrection: async (id: UUID, payload: { reason: string }) => api.records.submitCorrectionRequest(id, payload),
  upload: async (payload: Parameters<typeof api.records.uploadExternal>[0]) => api.records.uploadExternal(payload),
  updateProfile: async (fields: Parameters<typeof api.patient.updateProfile>[0]) => api.patient.updateProfile(fields),
  reverifySensitiveChange: (phone: string, code: string) => api.auth.verifyOtp(phone, code),
  updateHealthProfile: async (payload: Parameters<typeof api.patient.upsertEmergencyProfile>[0]) => api.patient.upsertEmergencyProfile(payload),
  async incomingReports(): Promise<LabSubmissionDetail[]> {
    if (data.mode === 'mock') {
      const mock = await mockModuleB()
      if (mock) return mock.patient.listIncoming()
    }
    const patient = api.patient as ModuleB['patient'] & { listIncomingReports?: () => Promise<LabSubmissionDetail[]> }
    if (patient.listIncomingReports) return patient.listIncomingReports()
    throw new ApiError('VALIDATION_FAILED')
  },
  async notifications() {
    if (data.mode === 'mock') return (await mockModuleB())?.patient.listNotifications() ?? []
    return api.notifications.list()
  },
  async markNotificationRead(id: UUID) {
    if (data.mode === 'mock') return (await mockModuleB())?.patient.markNotificationRead(id)
    return api.notifications.markNotificationRead(id)
  },
  async markAllNotificationsRead() {
    if (data.mode === 'mock') return (await mockModuleB())?.patient.markAllNotificationsRead()
    return api.notifications.markAllNotificationsRead()
  },
  async issueCardToken(patientId: UUID) {
    if (data.mode === 'mock') {
      const mock = await mockModuleB()
      if (mock) return mock.patient.issueToken(patientId)
    }
    const result = await api.healthCard.issueHealthCardToken(patientId)
    return { tokenId: result.id, token: result.token }
  },
  async revokeCardToken(tokenId: UUID) {
    if (data.mode === 'mock') return (await mockModuleB())?.patient.revokeToken(tokenId)
    return api.healthCard.revokeHealthCardToken(tokenId)
  },
}

export const labService = {
  verify: async (carelinkId: string, confirmation: string) => api.lab.labVerifyPatient(carelinkId, confirmation),
  submit: async (payload: Parameters<typeof api.lab.submit>[0], duplicateConfirmed = false) => {
    const lab = api.lab as ModuleB['lab'] & {
      submitWithDuplicateConfirmation?: (input: Parameters<ModuleB['lab']['submit']>[0], confirmed: boolean) => Promise<LabSubmission>
    }
    return lab.submitWithDuplicateConfirmation
      ? lab.submitWithDuplicateConfirmation(payload, duplicateConfirmed)
      : lab.submit(payload)
  },
  decide: async (id: UUID, decision: 'accept' | 'decline', reason?: string) => api.lab.decideLabSubmission(id, decision, reason),
  cancel: async (id: UUID) => api.lab.cancelLabSubmission(id),
  async ownSubmissions(): Promise<LabSubmissionDetail[]> {
    if (data.mode === 'mock') {
      const mock = await mockModuleB()
      if (mock) return mock.lab.listOwnSubmissions()
    }
    const lab = api.lab as ModuleB['lab'] & { listOwnSubmissions?: () => Promise<LabSubmissionDetail[]> }
    if (lab.listOwnSubmissions) return lab.listOwnSubmissions()
    throw new ApiError('VALIDATION_FAILED')
  },
  async workspace() {
    if (data.mode === 'mock') {
      const mock = await mockModuleB()
      if (mock) return mock.lab.getWorkspace()
    }
    const lab = api.lab as ModuleB['lab'] & {
      getWorkspace?: () => Promise<{ name: string; location: string | null }>
    }
    if (lab.getWorkspace) {
      const workspace = await lab.getWorkspace()
      return { name: workspace.name, location: workspace.location ?? 'Location not listed' }
    }
    throw new Error('B_LAB_WORKSPACE_LOOKUP_NOT_WIRED')
  },
  async notifications(): Promise<Notification[] | null> {
    if (data.mode === 'mock') return (await mockModuleB())?.lab.listNotifications() ?? null
    return filterLaboratoryNotifications(await api.notifications.list())
  },
  async markNotificationRead(id: UUID) {
    if (data.mode === 'mock') return (await mockModuleB())?.lab.markNotificationRead(id)
    return api.notifications.markNotificationRead(id)
  },
  async markAllNotificationsRead() {
    if (data.mode === 'mock') return (await mockModuleB())?.lab.markAllNotificationsRead()
    const notifications = filterLaboratoryNotifications(await api.notifications.list())
    await Promise.all(notifications.filter(item => !item.readAt).map(item => api.notifications.markNotificationRead(item.id)))
  },
}

/** Collect only patient-owned B data exposed by existing typed B operations. */
export async function exportPatientAccountData(): Promise<PatientAccountExport> {
  const [profile, healthProfile, pendingLabReports, firstPage] = await Promise.all([
    patientService.profile(),
    patientService.healthProfile(),
    patientService.incomingReports(),
    patientService.timeline({}, 1),
  ])
  const pages = [firstPage.items]
  const pageCount = Math.ceil(firstPage.total / 25)
  for (let page = 2; page <= pageCount; page++) pages.push((await patientService.timeline({}, page)).items)
  const records = (await Promise.all(pages.flat().map(item => patientService.record(item.id))))
    .filter(record => record.status === 'active')
  const attachmentEntries = await Promise.all(records.map(async record => [
    record.id, await patientService.recordAttachments(record.id),
  ] as const))

  return {
    format: 'carelink.patient-account.v1',
    exportedAt: new Date().toISOString(),
    scope: ['patient profile', 'health profile', 'pending laboratory report metadata', 'active medical records', 'record attachment metadata'],
    profile,
    healthProfile,
    pendingLabReports,
    medicalRecords: records,
    attachmentsByRecord: Object.fromEntries(attachmentEntries),
  }
}
