import { ApiError } from '../../contract/errors'
import type { ModuleB } from '../../contract/api'
import type { LabSubmission, Notification, TimelineFilters, UUID } from '../../contract/types'
import type { PatientRegistration, Contact } from '../../contract/types'
import type { PatientAccountExport } from './account-export'
import { assertGuardianRegistrationAvailable } from './registration-validation'
import { api, data } from '../../data'
import { getModuleBMock, type LabSubmissionDetail, type ModuleBMock, type PatientConsentItem, type PatientRecordAttachment, type TimelineFilterOptions } from '../../data/b-mock'

export type { LabSubmissionDetail, PatientConsentItem, PatientRecordAttachment, TimelineFilterOptions } from '../../data/b-mock'

function mockModuleB(): ModuleBMock | undefined {
  if (data.mode !== 'mock') return undefined
  const mock = getModuleBMock()
  if (!mock) throw new Error('Module B mock adapter was not initialized.')
  return mock
}

function moduleB() {
  return mockModuleB() ?? api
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
      const mock = getModuleBMock()
      if (mock) return mock.patient.registerMinor({ ...payload, guardian })
    }
    return moduleB().patient.registerPatient(payload)
  },
  profile: () => moduleB().patient.getProfile(),
  overview: () => moduleB().patient.getOverview(),
  healthProfile: () => moduleB().patient.getHealthProfile(),
  activity: () => moduleB().patient.getAccessActivity(),
  timeline: (filters: TimelineFilters = {}, page = 1) => moduleB().records.listTimeline(filters, page),
  async timelineFilterOptions(): Promise<TimelineFilterOptions | null> {
    const mock = mockModuleB()
    if (mock) return mock.timelineFilterOptions.list()
    const records = moduleB().records as ModuleB['records'] & {
      listTimelineFilterOptions?: () => Promise<TimelineFilterOptions>
    }
    return records.listTimelineFilterOptions ? records.listTimelineFilterOptions() : null
  },
  async consentHistory(): Promise<PatientConsentItem[] | null> {
    return mockModuleB()?.patient.listConsentHistory() ?? null
  },
  record: (id: UUID) => moduleB().records.getRecord(id),
  async recordAttachments(recordId: UUID): Promise<PatientRecordAttachment[]> {
    const records = moduleB().records as ModuleB['records'] & {
      listAttachments?: (id: UUID) => Promise<PatientRecordAttachment[]>
    }
    if (records.listAttachments) return records.listAttachments(recordId)
    throw new Error('B_RECORD_ATTACHMENT_LOOKUP_NOT_WIRED')
  },
  signedFileUrl: (attachmentId: UUID) => moduleB().records.getSignedFileUrl(attachmentId),
  setVisibility: (id: UUID, visibility: 'shared' | 'private') => moduleB().records.setRecordVisibility(id, visibility),
  quarantineRecord: (id: UUID, reason: string) => moduleB().records.quarantineRecord(id, reason),
  requestCorrection: (id: UUID, payload: { reason: string }) => moduleB().records.submitCorrectionRequest(id, payload),
  upload: (payload: Parameters<typeof api.records.uploadExternal>[0]) => moduleB().records.uploadExternal(payload),
  updateProfile: (fields: Parameters<typeof api.patient.updateProfile>[0]) => moduleB().patient.updateProfile(fields),
  reverifySensitiveChange: (phone: string, code: string) => api.auth.verifyOtp(phone, code),
  updateHealthProfile: (payload: Parameters<typeof api.patient.upsertEmergencyProfile>[0]) => moduleB().patient.upsertEmergencyProfile(payload),
  async incomingReports(): Promise<LabSubmissionDetail[]> {
    if (data.mode === 'mock') {
      const mock = mockModuleB()
      if (mock) return mock.lab.listIncoming()
    }
    const patient = moduleB().patient as ModuleB['patient'] & { listIncomingReports?: () => Promise<LabSubmissionDetail[]> }
    if (patient.listIncomingReports) return patient.listIncomingReports()
    throw new ApiError('VALIDATION_FAILED')
  },
  async notifications() {
    if (data.mode === 'mock') return mockModuleB()?.inbox.list() ?? []
    return api.notifications.list()
  },
  async markNotificationRead(id: UUID) {
    if (data.mode === 'mock') return mockModuleB()?.inbox.markRead(id)
    return api.notifications.markNotificationRead(id)
  },
  async markAllNotificationsRead() {
    if (data.mode === 'mock') return mockModuleB()?.inbox.markAllRead()
    return api.notifications.markAllNotificationsRead()
  },
  async issueCardToken(patientId: UUID) {
    if (data.mode === 'mock') {
      const mock = mockModuleB()
      if (mock) return mock.patientHealthCard.issueToken(patientId)
    }
    const result = await api.healthCard.issueHealthCardToken(patientId)
    return { tokenId: result.id, token: result.token }
  },
  async revokeCardToken(tokenId: UUID) {
    if (data.mode === 'mock') return mockModuleB()?.patientHealthCard.revokeToken(tokenId)
    return api.healthCard.revokeHealthCardToken(tokenId)
  },
}

export const labService = {
  verify: (carelinkId: string, confirmation: string) => moduleB().lab.labVerifyPatient(carelinkId, confirmation),
  submit: (payload: Parameters<typeof api.lab.submit>[0], duplicateConfirmed = false) => {
    const lab = moduleB().lab as ModuleB['lab'] & {
      submitWithDuplicateConfirmation?: (input: Parameters<ModuleB['lab']['submit']>[0], confirmed: boolean) => Promise<LabSubmission>
    }
    return lab.submitWithDuplicateConfirmation
      ? lab.submitWithDuplicateConfirmation(payload, duplicateConfirmed)
      : lab.submit(payload)
  },
  decide: (id: UUID, decision: 'accept' | 'decline', reason?: string) => moduleB().lab.decideLabSubmission(id, decision, reason),
  cancel: (id: UUID) => moduleB().lab.cancelLabSubmission(id),
  async incomingReports(): Promise<LabSubmissionDetail[]> {
    if (data.mode === 'mock') {
      const mock = mockModuleB()
      if (mock) return mock.lab.listIncoming()
    }
    return patientService.incomingReports()
  },
  async ownSubmissions(): Promise<LabSubmissionDetail[]> {
    if (data.mode === 'mock') {
      const mock = mockModuleB()
      if (mock) return mock.lab.listOwnSubmissions()
    }
    const lab = moduleB().lab as ModuleB['lab'] & { listOwnSubmissions?: () => Promise<LabSubmissionDetail[]> }
    if (lab.listOwnSubmissions) return lab.listOwnSubmissions()
    throw new ApiError('VALIDATION_FAILED')
  },
  async workspace() {
    if (data.mode === 'mock') {
      const mock = mockModuleB()
      if (mock) return mock.lab.getWorkspace()
    }
    const lab = moduleB().lab as ModuleB['lab'] & {
      getWorkspace?: () => Promise<{ name: string; location: string | null }>
    }
    if (lab.getWorkspace) {
      const workspace = await lab.getWorkspace()
      return { name: workspace.name, location: workspace.location ?? 'Location not listed' }
    }
    throw new Error('B_LAB_WORKSPACE_LOOKUP_NOT_WIRED')
  },
  async notifications(): Promise<Notification[] | null> {
    if (data.mode === 'mock') return mockModuleB()?.lab.listNotifications() ?? null
    return filterLaboratoryNotifications(await api.notifications.list())
  },
  async markNotificationRead(id: UUID) {
    if (data.mode === 'mock') return mockModuleB()?.lab.markNotificationRead(id)
    return api.notifications.markNotificationRead(id)
  },
  async markAllNotificationsRead() {
    if (data.mode === 'mock') return mockModuleB()?.lab.markAllNotificationsRead()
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
