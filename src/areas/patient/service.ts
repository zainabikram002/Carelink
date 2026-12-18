import { ApiError } from '../../contract/errors'
import type { UUID } from '../../contract/types'
import type { PatientRegistration, Contact } from '../../contract/types'
import { api, data } from '../../data'
import { getModuleBMock, type LabSubmissionDetail } from '../../data/b-mock'

export type { LabSubmissionDetail } from '../../data/b-mock'

export const patientService = {
  async register(payload: PatientRegistration, guardian?: Contact & { identityNumber: string }) {
    if (guardian && data.mode === 'mock') {
      const mock = getModuleBMock()
      if (mock) return mock.patient.registerMinor({ ...payload, guardian })
    }
    if (guardian) throw new ApiError('VALIDATION_FAILED')
    return api.patient.registerPatient(payload)
  },
  profile: () => api.patient.getProfile(),
  overview: () => api.patient.getOverview(),
  healthProfile: () => api.patient.getHealthProfile(),
  activity: () => api.patient.getAccessActivity(),
  timeline: (type?: Parameters<typeof api.records.listTimeline>[0]['type']) =>
    api.records.listTimeline(type ? { type } : {}, 1),
  record: (id: UUID) => api.records.getRecord(id),
  signedFileUrl: (attachmentId: UUID) => api.records.getSignedFileUrl(attachmentId),
  setVisibility: (id: UUID, visibility: 'shared' | 'private') => api.records.setRecordVisibility(id, visibility),
  upload: (payload: Parameters<typeof api.records.uploadExternal>[0]) => api.records.uploadExternal(payload),
  updateProfile: (fields: Parameters<typeof api.patient.updateProfile>[0]) => api.patient.updateProfile(fields),
  reverifySensitiveChange: (phone: string, code: string) => api.auth.verifyOtp(phone, code),
  updateHealthProfile: (payload: Parameters<typeof api.patient.upsertEmergencyProfile>[0]) => api.patient.upsertEmergencyProfile(payload),
  async incomingReports(): Promise<LabSubmissionDetail[]> {
    if (data.mode === 'mock') {
      const mock = getModuleBMock()
      if (mock) return mock.lab.listIncoming()
    }
    throw new ApiError('VALIDATION_FAILED')
  },
  async notifications() {
    if (data.mode === 'mock') return getModuleBMock()?.inbox.list() ?? []
    return api.notifications.list()
  },
  async markNotificationRead(id: UUID) {
    if (data.mode === 'mock') return getModuleBMock()?.inbox.markRead(id)
    return api.notifications.markNotificationRead(id)
  },
  async markAllNotificationsRead() {
    if (data.mode === 'mock') return getModuleBMock()?.inbox.markAllRead()
    return api.notifications.markAllNotificationsRead()
  },
  async issueCardToken(patientId: UUID) {
    if (data.mode === 'mock') {
      const mock = getModuleBMock()
      if (mock) return mock.patientHealthCard.issueToken(patientId)
    }
    const result = await api.healthCard.issueHealthCardToken(patientId)
    return { tokenId: result.id, token: result.token }
  },
  async revokeCardToken(tokenId: UUID) {
    if (data.mode === 'mock') return getModuleBMock()?.patientHealthCard.revokeToken(tokenId)
    return api.healthCard.revokeHealthCardToken(tokenId)
  },
}

export const labService = {
  verify: (carelinkId: string, confirmation: string) => api.lab.labVerifyPatient(carelinkId, confirmation),
  submit: (payload: Parameters<typeof api.lab.submit>[0]) => api.lab.submit(payload),
  decide: (id: UUID, decision: 'accept' | 'decline', reason?: string) => api.lab.decideLabSubmission(id, decision, reason),
  cancel: (id: UUID) => api.lab.cancelLabSubmission(id),
  async incomingReports(): Promise<LabSubmissionDetail[]> {
    if (data.mode === 'mock') {
      const mock = getModuleBMock()
      if (mock) return mock.lab.listIncoming()
    }
    throw new ApiError('VALIDATION_FAILED')
  },
  async ownSubmissions(): Promise<LabSubmissionDetail[]> {
    if (data.mode === 'mock') {
      const mock = getModuleBMock()
      if (mock) return mock.lab.listOwnSubmissions()
    }
    throw new ApiError('VALIDATION_FAILED')
  },
  async workspace() {
    if (data.mode === 'mock') {
      const mock = getModuleBMock()
      if (mock) return mock.lab.getWorkspace()
    }
    return { name: 'Laboratory workspace', location: 'Live lab profile API pending' }
  },
}
