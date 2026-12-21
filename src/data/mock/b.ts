import { ApiError } from '../../contract/errors'
import type { ModuleB } from '../../contract/api'
import type {
  AccessActivity, HealthProfile, LabSubmission, MedicalRecord, Notification, PatientOverview,
  PatientProfile, PatientRegistration, Contact, RecordType, TimelineFilters, TimelineItem, UUID,
} from '../../contract/types'
import type { ContextType, LabStatus, RecordSource, Visibility } from '../../contract/enums'
import { pendingB } from '../pending'
import { createFixtures } from './fixtures'
import { validateReportFile } from './report-file'

export interface LabSubmissionDetail extends LabSubmission {
  patientId?: UUID
  carelinkId: string
  title: string
  testName: string
  type: 'lab' | 'imaging'
  testDate: string
  labName: string
  notes: string
  fileName: string
  decidedAt: string | null
  attachments?: PatientRecordAttachment[]
}

export interface TimelineFilterOptions {
  doctors: { id: UUID; label: string }[]
  hospitals: { id: UUID; label: string }[]
  labs: { id: UUID; label: string }[]
  episodes: { id: UUID; label: string }[]
  bodyRegions: string[]
}

export interface PatientConsentItem {
  consentType: 'terms' | 'privacy' | 'emergency'
  policyVersion: string
  grantedAt: string
}

export interface PatientRecordAttachment {
  id: UUID
  mimeType: string
  fileBytes: number
}

export interface ModuleBMockExtras {
  patient: {
    registerMinor: (payload: PatientRegistration & { guardian: Contact }) => Promise<{ id: UUID; carelinkId: string }>
    getGuardianContact: (patientId: UUID) => Promise<Contact | null>
    listConsentHistory: () => Promise<PatientConsentItem[]>
  }
  inbox: {
    list: () => Promise<Notification[]>
    markRead: (id: UUID) => Promise<void>
    markAllRead: () => Promise<void>
  }
  lab: {
    listIncoming: () => Promise<LabSubmissionDetail[]>
    listOwnSubmissions: () => Promise<LabSubmissionDetail[]>
    getWorkspace: () => Promise<{ name: string; location: string }>
    listNotifications: () => Promise<Notification[]>
    markNotificationRead: (id: UUID) => Promise<void>
    markAllNotificationsRead: () => Promise<void>
    runQuarantineReaper: (at?: string) => Promise<void>
    getSubmissionFileState: (id: UUID) => 'quarantined' | 'stored' | 'scheduled_for_purge' | 'purged' | 'missing'
  }
  timelineFilterOptions: { list: () => Promise<TimelineFilterOptions> }
  patientHealthCard: {
    issueToken: (patientId: UUID) => Promise<{ tokenId: UUID; token: string }>
    revokeToken: (tokenId: UUID) => Promise<void>
  }
  records: {
    listAttachments: (recordId: UUID) => Promise<PatientRecordAttachment[]>
  }
}

export type ModuleBMock = ModuleB & ModuleBMockExtras

let currentModuleBMock: ModuleBMock | undefined

export function getModuleBMock(): ModuleBMock | undefined {
  return currentModuleBMock
}

// The session-bound shared adapter uses this approved ModuleB surface. B-only
// preview operations remain available only through the private helper below.
export function createModuleBMock(): ModuleB {
  mockB()
  if (!currentModuleBMock) throw new Error('B mock adapter was not initialized')
  const source = currentModuleBMock
  return {
    patient: {
      registerPatient: source.patient.registerPatient,
      transitionMinorToAdult: source.patient.transitionMinorToAdult,
      getProfile: source.patient.getProfile,
      updateProfile: source.patient.updateProfile,
      getOverview: source.patient.getOverview,
      getHealthProfile: source.patient.getHealthProfile,
      upsertEmergencyProfile: source.patient.upsertEmergencyProfile,
      getAccessActivity: source.patient.getAccessActivity,
    },
    records: {
      createMedicalRecord: source.records.createMedicalRecord,
      updateMedicalRecord: source.records.updateMedicalRecord,
      addRecordAddendum: source.records.addRecordAddendum,
      setRecordVisibility: source.records.setRecordVisibility,
      quarantineRecord: source.records.quarantineRecord,
      submitCorrectionRequest: source.records.submitCorrectionRequest,
      listTimeline: source.records.listTimeline,
      getRecord: source.records.getRecord,
      getSignedFileUrl: source.records.getSignedFileUrl,
      uploadExternal: source.records.uploadExternal,
      listDoctorTimeline: source.records.listDoctorTimeline,
      getEmergencySummary: source.records.getEmergencySummary,
    },
    lab: {
      labVerifyPatient: source.lab.labVerifyPatient,
      submit: source.lab.submit,
      decideLabSubmission: source.lab.decideLabSubmission,
      cancelLabSubmission: source.lab.cancelLabSubmission,
    },
  }
}

// Preserve the Phase 2 internal name for any local callers; the agreed shared
// factory contract is createModuleBMock(): ModuleB.
export const createBMockAdapter = createModuleBMock

function now() {
  return new Date().toISOString()
}

function registeredProfile(payload: PatientRegistration): PatientProfile {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const code = Array.from({ length: 8 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join('')
  return {
    id: crypto.randomUUID(), carelinkId: `CL-${code.slice(0,4)}-${code.slice(4)}`,
    fullName: payload.fullName, dateOfBirth: payload.dateOfBirth, phone: payload.phone,
    email: payload.email, address: payload.address,
  }
}

function makeRecord(input: {
  id: UUID
  patientId: UUID
  recordType: RecordType
  recordSource: RecordSource
  visibility?: Visibility
  eventDate: string
  title: string
  provider: string
  payload?: MedicalRecord['payload']
  authorUserId?: UUID
  orgType?: ContextType | null
  orgId?: UUID | null
  episodeId?: UUID | null
  bodyRegion?: string | null
}): MedicalRecord {
  return {
    ...input,
    status: 'active',
    reviewStatus: input.recordType === 'lab' || input.recordType === 'imaging' ? 'unreviewed' : null,
    visibility: input.visibility ?? 'shared',
    payload: input.payload ?? { summary: 'Fictional demo content for this patient record.' },
    authorUserId: input.authorUserId ?? '00000000-0000-4000-8000-000600000001',
    orgType: input.orgType !== undefined ? input.orgType : input.recordSource === 'clinic_verified' ? 'clinic' : input.orgId ? 'hospital' : null,
    orgId: input.orgId ?? null,
    episodeId: input.episodeId ?? null,
    bodyRegion: input.bodyRegion ?? null,
    currentVersion: 1,
    createdAt: `${input.eventDate}T09:00:00.000Z`,
  }
}

function sampleRecords(patientId: UUID, patientUserId: UUID, doctorUserId: UUID, ids: UUID[], cityId: UUID,
  centralId: UUID, clinicId: UUID, cityLabId: UUID, northsideLabId: UUID) {
  const seed = [
    ['consultation', 'Annual follow-up', 'City General', '2026-12-15', 'shared', 'hospital_verified'],
    ['prescription', 'Vitamin D supplement', 'City General', '2026-12-15', 'shared', 'hospital_verified'],
    ['lab', 'Complete blood count', 'City General Laboratory', '2026-12-10', 'shared', 'lab_submitted'],
    ['diagnosis', 'Seasonal rhinitis', 'West End Clinic', '2026-11-28', 'shared', 'clinic_verified'],
    ['imaging', 'Knee X-ray', 'Northside Diagnostic Lab', '2026-11-20', 'private', 'patient_uploaded'],
    ['consultation', 'Follow-up consultation', 'Central Hospital', '2026-11-12', 'shared', 'hospital_verified'],
    ['lab', 'Lipid profile', 'City General Laboratory', '2026-10-30', 'shared', 'lab_submitted'],
    ['prescription', 'Antihistamine plan', 'West End Clinic', '2026-10-22', 'shared', 'clinic_verified'],
    ['consultation', 'Urgent care visit', 'City General', '2026-09-17', 'shared', 'hospital_verified'],
    ['lab', 'Thyroid panel', 'Northside Diagnostic Lab', '2026-08-05', 'shared', 'lab_submitted'],
    ['diagnosis', 'Penicillin allergy record', 'Central Hospital', '2026-06-12', 'private', 'hospital_verified'],
    ['consultation', 'Initial visit', 'City General', '2026-03-04', 'shared', 'hospital_verified'],
  ] as const

  return seed.map(([recordType, title, provider, eventDate, visibility, recordSource], i) => {
    const isLab = provider === 'City General Laboratory' || provider === 'Northside Diagnostic Lab'
    const isClinic = provider === 'West End Clinic'
    const patientUploaded = title === 'Knee X-ray'
    const orgId = provider === 'Central Hospital' ? centralId : isClinic ? clinicId
      : provider === 'City General Laboratory' ? cityLabId : provider === 'Northside Diagnostic Lab' ? northsideLabId : cityId
    // AI preview data is fictional and confined to mock mode; these intervals
    // belong to these sample results, not to a general clinical standard.
    const payload: MedicalRecord['payload'] = { summary: `Fictional ${String(recordType)} information from ${provider}.` }
    if (title === 'Complete blood count') {
      payload.results = [
        { testName: 'Hemoglobin', result: '11.8', unit: 'g/dL', referenceRange: { lower: '12.0', upper: '15.0', unit: 'g/dL', lowerInclusive: true, upperInclusive: true }, abnormalFlag: 'Low' },
        { testName: 'White blood cell count', result: '7.5', unit: '10^9/L', referenceRange: { lower: '4.0', upper: '10.0', unit: '10^9/L', lowerInclusive: true, upperInclusive: true }, abnormalFlag: 'Normal' },
        { testName: 'Platelets', result: '410', unit: '10^9/L', referenceRange: { lower: '150', upper: '400', unit: '10^9/L', lowerInclusive: true, upperInclusive: true }, abnormalFlag: 'High' },
      ]
    }
    if (title === 'Annual follow-up') {
      payload.chiefComplaint = 'Routine fictional follow-up.'
      payload.findings = 'Follow-up visit documented in the fictional record.'
      payload.plan = 'Review the recorded report at a follow-up visit.'
    }
    if (title === 'Vitamin D supplement') {
      payload.drug = title
      payload.frequency = 'Weekly'
      payload.instructions = 'Fictional demonstration record; complete prescription instructions were not supplied.'
    }
    return makeRecord({
      id: ids[i]!, patientId, recordType, title, provider, eventDate,
      visibility, recordSource,
      orgType: isLab && !patientUploaded ? 'laboratory' : isClinic ? 'clinic' : patientUploaded ? null : 'hospital',
      orgId: patientUploaded ? null : orgId,
      authorUserId: patientUploaded ? patientUserId : doctorUserId,
      bodyRegion: title === 'Knee X-ray' ? 'Knee' : title === 'Complete blood count' || title === 'Lipid profile' ? 'Systemic' : null,
      payload,
    })
  })
}

function submission(input: Omit<LabSubmissionDetail, 'submittedAt' | 'decidedAt'> & {
  submittedAt: string; decidedAt?: string | null
}): LabSubmissionDetail {
  return { ...input, decidedAt: input.decidedAt ?? null }
}

function statusFor(s: LabSubmissionDetail): LabStatus {
  return s.status
}

export function mockB(): ModuleB {
  const fixtures = createFixtures()
  const patientId = fixtures.amina.id
  const patientUserId = fixtures.amina.userId
  const doctorUserId = fixtures.samira.userId
  const carelinkId = fixtures.amina.carelinkId
  const dob = '1998-05-14'
  // Fictional mock-only verifier; never used as a live identity source.
  const mockIdentityLastFour = '7319'
  const baselineProfile: PatientProfile = {
    id: patientId,
    carelinkId,
    fullName: fixtures.amina.name,
    dateOfBirth: dob,
    phone: '+92 300 555 0042',
    email: 'amina@carelink.invalid',
    address: 'Gulberg, Lahore',
  }
  const records = sampleRecords(patientId, patientUserId, doctorUserId, fixtures.recordIds, fixtures.city.id,
    fixtures.central.id, fixtures.clinic.id, fixtures.labs[0]!.id, fixtures.labs[1]!.id)
  const healthProfile: HealthProfile = {
    bloodGroup: 'O-negative',
    allergies: [{ name: 'Penicillin', severity: 'severe', reaction: 'Hives and breathing difficulty' }],
    chronicConditions: ['Seasonal rhinitis'],
    medications: [
      { name: 'Vitamin D', source: 'doctor', details: 'Weekly · recorded by Dr. Samira Khan' },
      { name: 'Antihistamine', source: 'patient', details: 'As needed · reported by patient' },
    ],
    devices: [], organDonor: false, pregnant: undefined,
    emergencyContact: { name: 'Yusuf A.', relation: 'Parent', phone: '+92 300 555 0120' },
  }
  let profile = structuredClone(baselineProfile)
  let health = structuredClone(healthProfile)
  let currentRecords = records
  const guardianContacts = new Map<UUID, Contact>()
  let consentHistory: PatientConsentItem[] = (['terms', 'privacy', 'emergency'] as const).map(consentType => ({
    consentType, policyVersion: 'demo-v1', grantedAt: fixtures.now,
  }))
  const patientNotifications: Notification[] = [
    ...fixtures.notificationIds.map((id, i) => {
      const activityIndex = (i - 1 + fixtures.pendingLabSubmissionIds.length) % fixtures.pendingLabSubmissionIds.length
      const activityId = `00000000-0000-4000-8000-0022${String(activityIndex + 1).padStart(8, '0')}`
      return {
      id, title: [
        'A lab report is waiting for your decision', 'Your record was shared with Dr. Samira Khan',
        'Health profile updated', 'Appointment reminder', 'Welcome to CareLink',
      ][i]!,
      body: [
        'A new report from City General Laboratory is ready for you to review.',
        'A doctor opened shared records during an appointment session.',
        'Your emergency contact details were saved.',
        'You have an upcoming visit. Appointment booking is handled in the booking module.',
        'This is a fictional demo workspace. No real patient data is used.',
      ][i]!,
      entityType: i === 0 ? 'lab_submission' : 'patient_activity',
      entityId: i === 0 ? fixtures.pendingLabSubmissionIds[0]! : activityId,
      createdAt: `2026-12-${18 - i}T08:00:00.000Z`,
      readAt: i > 1 ? `2026-12-${18 - i}T08:10:00.000Z` : null,
      }
    }),
  ]
  const incoming: LabSubmissionDetail[] = [
    submission({ id: fixtures.pendingLabSubmissionIds[0]!, patientId, carelinkId,
      title: 'Complete blood count', testName: 'Complete blood count', type: 'lab', testDate: '2026-12-18',
      labName: 'City General Laboratory', notes: 'Routine check requested by your care team.',
      fileName: 'cbc-report.pdf', status: 'pending_patient', submittedAt: '2026-12-18T08:10:00.000Z' }),
    submission({ id: fixtures.pendingLabSubmissionIds[1]!, patientId, carelinkId,
      title: 'Chest X-ray', testName: 'Chest X-ray', type: 'imaging', testDate: '2026-12-16',
      labName: 'Northside Diagnostic Lab', notes: 'Imaging report submitted for your review.',
      fileName: 'chest-xray.png', status: 'pending_patient', submittedAt: '2026-12-17T11:30:00.000Z' }),
    submission({ id: fixtures.pendingLabSubmissionIds[2]!, patientId, carelinkId,
      title: 'Lipid profile', testName: 'Lipid profile', type: 'lab', testDate: '2026-12-11',
      labName: 'City General Laboratory', notes: 'Fasting sample.',
      fileName: 'lipid-profile.jpg', status: 'pending_patient', submittedAt: '2026-12-16T10:15:00.000Z' }),
  ]
  const ownSubmissions: LabSubmissionDetail[] = []
  const labNotifications: Notification[] = []
  const accessActivity: AccessActivity[] = [
    { id: '00000000-0000-4000-8000-002200000001', doctor: 'Dr. Samira Khan', organization: 'City General',
      type: 'appointment', startedAt: '2026-12-15T09:30:00.000Z', endedAt: '2026-12-15T10:00:00.000Z', openedCount: 3 },
    { id: '00000000-0000-4000-8000-002200000002', doctor: 'Dr. Adeel Abbas', organization: 'Central Hospital',
      type: 'emergency', startedAt: '2026-12-10T19:05:00.000Z', endedAt: '2026-12-10T19:21:00.000Z', openedCount: 1 },
    { id: '00000000-0000-4000-8000-002200000003', doctor: 'Dr. Samira Khan', organization: 'West End Clinic',
      type: 'appointment', startedAt: '2026-11-28T11:00:00.000Z', endedAt: '2026-11-28T11:18:00.000Z', openedCount: 2 },
  ]
  const audit: { action: string; entityId?: UUID; at: string }[] = []
  let cardToken: { tokenId: UUID; token: string } | null = null
  const lookupFailures: number[] = []
  const submissionTimes: number[] = []
  const quarantinedFiles = new Map<UUID, { file: File; purgeAt: number | null }>()
  const medicalFiles = new Map<UUID, File>()
  const recordAttachments = new Map<UUID, PatientRecordAttachment[]>()
  const pendingCorrections = new Map<UUID, UUID>()
  const purgedFiles = new Set<UUID>()

  function log(action: string, entityId?: UUID) {
    audit.push({ action, entityId, at: now() })
  }

  function setSubmissionStatus(item: LabSubmissionDetail, status: LabStatus) {
    item.status = status
    item.decidedAt = now()
    return item
  }

  function patientNotification(title: string, body: string, submissionId: UUID) {
    patientNotifications.unshift({ id: crypto.randomUUID(), title, body, entityType: 'lab_submission',
      entityId: submissionId, createdAt: now(), readAt: null })
  }

  function labNotification(title: string, body: string, submissionId: UUID) {
    labNotifications.unshift({ id: crypto.randomUUID(), title, body, entityType: 'lab_submission',
      entityId: submissionId, createdAt: now(), readAt: null })
  }

  function expireSubmission(item: LabSubmissionDetail, at: number) {
    if (item.status !== 'pending_patient' || Date.parse(item.submittedAt) + 7 * 24 * 60 * 60_000 > at) return
    setSubmissionStatus(item, 'expired')
    const file = quarantinedFiles.get(item.id)
    if (file) file.purgeAt = at
    log('lab.submission_expired', item.id)
    patientNotification('Report expired', `The response window for ${item.title} has ended.`, item.id)
    labNotification('Report expired', `The patient response window for ${item.title} has ended.`, item.id)
  }

  function runQuarantineReaper(at: number) {
    for (const item of incoming) expireSubmission(item, at)
    for (const [id, entry] of quarantinedFiles) {
      if (entry.purgeAt !== null && entry.purgeAt <= at) {
        quarantinedFiles.delete(id)
        purgedFiles.add(id)
        const expiredSubmission = incoming.find(item => item.id === id)
        if (expiredSubmission) expiredSubmission.attachments = []
        log('lab.quarantined_file_purged', id)
      }
    }
  }

  function timelineFilterOptions(): TimelineFilterOptions {
    return {
      doctors: currentRecords.some(record => record.authorUserId === doctorUserId)
        ? [{ id: doctorUserId, label: 'Dr. Samira Khan' }] : [],
      hospitals: [fixtures.city, fixtures.central].map(({ id, name }) => ({ id, label: name })),
      labs: fixtures.labs.map(({ id, name }) => ({ id, label: name })),
      episodes: [...new Set(currentRecords.flatMap(record => record.episodeId ? [record.episodeId] : []))]
        .map(id => ({ id, label: 'Care episode' })),
      bodyRegions: [...new Set(currentRecords.flatMap(record => record.bodyRegion ? [record.bodyRegion] : []))].sort(),
    }
  }

  const api: ModuleB = {
    patient: {
      ...pendingB.patient,
      async registerPatient(payload) {
        if (payload.identityNumber.replace(/\s/g, '') === 'DEMO-0042') throw new ApiError('VALIDATION_FAILED')
        profile = registeredProfile(payload)
        health = { ...health, emergencyContact: structuredClone(payload.emergencyContact) }
        consentHistory = (['terms', 'privacy', 'emergency'] as const).map(consentType => ({
          consentType, policyVersion: 'demo-v1', grantedAt: now(),
        }))
        log('patient.registered', profile.id)
        return { id: profile.id, carelinkId: profile.carelinkId }
      },
      async transitionMinorToAdult() { log('patient.guardian_transition', patientId) },
      async getProfile() { return structuredClone(profile) },
      async updateProfile(fields) {
        profile = { ...profile, ...fields }
        log('patient.profile_updated', patientId)
        return structuredClone(profile)
      },
      async getOverview(): Promise<PatientOverview> {
        return {
          profile: structuredClone(profile), bloodGroup: health.bloodGroup,
          medications: structuredClone(health.medications), nextAppointment: null,
          pendingReports: incoming.filter(s => s.status === 'pending_patient').length,
          recentActivity: accessActivity.slice(0, 2),
          unread: patientNotifications.filter(n => n.readAt === null).length,
        }
      },
      async getHealthProfile() { return structuredClone(health) },
      async upsertEmergencyProfile(payload) {
        health = structuredClone(payload)
        log('patient.health_profile_updated', patientId)
        return structuredClone(health)
      },
      async getAccessActivity() { return structuredClone(accessActivity) },
    },
    records: {
      ...pendingB.records,
      async createMedicalRecord(id, type, payload) {
        const record = makeRecord({ id: crypto.randomUUID(), patientId: id, recordType: type,
          recordSource: 'patient_uploaded', visibility: 'private', eventDate: String(payload.eventDate ?? now().slice(0, 10)),
          title: String(payload.title ?? 'Patient uploaded report'), provider: 'Patient upload',
          payload: Object.fromEntries(Object.entries(payload).map(([k, v]) => [k, String(v)])) })
        currentRecords = [record, ...currentRecords]
        log('record.created', record.id)
        return { id: record.id }
      },
      async updateMedicalRecord(id, payload) {
        const record = currentRecords.find(r => r.id === id)
        if (!record) throw new ApiError('VALIDATION_FAILED')
        record.payload = { ...record.payload, ...payload }
        record.currentVersion += 1
        log('record.version_created', id)
        return { id }
      },
      async addRecordAddendum() {
        const id = crypto.randomUUID(); log('record.addendum_created', id); return { id }
      },
      async setRecordVisibility(id, visibility) {
        const record = currentRecords.find(r => r.id === id)
        if (!record) throw new ApiError('VALIDATION_FAILED')
        record.visibility = visibility
        log('record.visibility_changed', id)
      },
      async quarantineRecord(id, reason) {
        if (reason.trim().length < 3 || reason.trim().length > 500) throw new ApiError('VALIDATION_FAILED')
        const record = currentRecords.find(r => r.id === id && r.patientId === patientId && r.status === 'active')
        if (!record) throw new ApiError('VALIDATION_FAILED')
        record.status = 'quarantined'
        log('record.quarantined', id)
      },
      async submitCorrectionRequest(recordId, payload) {
        const record = currentRecords.find(item => item.id === recordId && item.status === 'active')
        if (!record) throw new ApiError('VALIDATION_FAILED')
        const reason = typeof payload.reason === 'string' ? payload.reason.trim() : ''
        if (reason.length < 3 || reason.length > 500) throw new ApiError('VALIDATION_FAILED')
        const existingId = pendingCorrections.get(recordId)
        if (existingId) return { id: existingId, status: 'pending' }
        const id = crypto.randomUUID(); pendingCorrections.set(recordId, id); log('record.correction_requested', id); return { id, status: 'pending' }
      },
      async listTimeline(filters: TimelineFilters, page: number) {
        const pageSize = 25
        const filtered = currentRecords.filter(r => r.status === 'active' &&
          (!filters.type || r.recordType === filters.type) &&
          (!filters.from || r.eventDate >= filters.from) && (!filters.to || r.eventDate <= filters.to) &&
          (!filters.doctorId || r.authorUserId === filters.doctorId) &&
          (!filters.hospitalId || (r.orgType === 'hospital' && r.orgId === filters.hospitalId)) &&
          (!filters.labId || (r.orgType === 'laboratory' && r.orgId === filters.labId)) &&
          (!filters.episodeId || r.episodeId === filters.episodeId) &&
          (!filters.bodyRegion || r.bodyRegion === filters.bodyRegion))
        filtered.sort((a, b) => b.eventDate.localeCompare(a.eventDate))
        const items: TimelineItem[] = filtered.slice(Math.max(0, page - 1) * pageSize, page * pageSize)
        return { items: structuredClone(items), total: filtered.length }
      },
      async getRecord(id) {
        const record = currentRecords.find(r => r.id === id && r.status === 'active')
        if (!record) throw new ApiError('VALIDATION_FAILED')
        return structuredClone(record)
      },
      async getSignedFileUrl(attachmentId) {
        runQuarantineReaper(Date.now())
        let file = medicalFiles.get(attachmentId)
        if (!file) {
          const pendingItem = incoming.find(item => item.status === 'pending_patient' &&
            item.attachments?.some(attachment => attachment.id === attachmentId))
          if (pendingItem) file = quarantinedFiles.get(pendingItem.id)?.file
        }
        if (!file) throw new ApiError('VALIDATION_FAILED')
        const url = URL.createObjectURL(file)
        log('file.url_issued', attachmentId)
        return { url, expiresAt: new Date(Date.now() + 5 * 60_000).toISOString() }
      },
      async uploadExternal(payload) {
        await validateReportFile(payload.file)
        const id = crypto.randomUUID()
        const attachmentId = crypto.randomUUID()
        const record = makeRecord({ id, patientId, recordType: payload.testName.toLowerCase().includes('x-ray') ? 'imaging' : 'lab',
          recordSource: 'patient_uploaded', visibility: 'private_until_shared', eventDate: payload.testDate,
          title: payload.title, provider: payload.labName, payload: { testName: payload.testName, description: payload.description } })
        currentRecords = [record, ...currentRecords]
        medicalFiles.set(attachmentId, payload.file)
        recordAttachments.set(id, [{ id: attachmentId, mimeType: payload.file.type, fileBytes: payload.file.size }])
        log('record.external_upload', id)
        return { id }
      },
      async listDoctorTimeline(id, filters, page) {
        const result = await api.records.listTimeline(filters, page)
        return { items: result.items.filter(r => r.patientId === id && r.visibility === 'shared'), total: result.items.filter(r => r.patientId === id && r.visibility === 'shared').length }
      },
      async getEmergencySummary(id) {
        if (id !== patientId) throw new ApiError('FORBIDDEN')
        return { ...structuredClone(health), diagnoses: ['Seasonal rhinitis'] }
      },
    },
    lab: {
      ...pendingB.lab,
      async labVerifyPatient(id, confirmation) {
        const recent = lookupFailures.filter(time => time > Date.now() - 60 * 60_000)
        if (recent.length >= 5) { log('lab.patient_lookup_rate_limited'); throw new ApiError('RATE_LIMITED') }
        if (id !== carelinkId || ![dob, mockIdentityLastFour].includes(confirmation)) {
          lookupFailures.push(Date.now())
          if (lookupFailures.filter(time => time > Date.now() - 60 * 60_000).length >= 5) log('lab.suspicious_identity_matches')
          throw new ApiError('IDENTITY_MISMATCH')
        }
        return { maskedName: 'Amina Y.', age: 28 }
      },
      async submit(payload) {
        const recent = submissionTimes.filter(time => time > Date.now() - 60 * 60_000)
        if (recent.length >= 30) throw new ApiError('RATE_LIMITED')
        const normalizedPatient = payload.carelinkId.trim().toUpperCase()
        const normalizedTest = payload.testName.trim().replace(/\s+/g, ' ').toLowerCase()
        if (ownSubmissions.some(item => item.status === 'declined' &&
          item.carelinkId.trim().toUpperCase() === normalizedPatient &&
          item.testName.trim().replace(/\s+/g, ' ').toLowerCase() === normalizedTest && item.testDate === payload.testDate)) {
          throw new ApiError('SUBMISSION_ALREADY_DECIDED')
        }
        await validateReportFile(payload.file)
        submissionTimes.push(Date.now())
        const item = submission({ id: crypto.randomUUID(), patientId, carelinkId: payload.carelinkId,
          title: payload.testName, testName: payload.testName, type: payload.type, testDate: payload.testDate,
          labName: 'City General Laboratory', notes: payload.notes ?? '', fileName: payload.file.name,
          status: 'pending_patient', submittedAt: now() })
        const attachmentId = crypto.randomUUID()
        item.attachments = [{ id: attachmentId, mimeType: payload.file.type, fileBytes: payload.file.size }]
        ownSubmissions.unshift(item)
        incoming.unshift(item)
        quarantinedFiles.set(item.id, { file: payload.file, purgeAt: null })
        log('lab.submission_created', item.id)
        patientNotification('A lab report is waiting for your decision',
          'A new report from City General Laboratory is ready for you to review.', item.id)
        labNotification('Report submitted', `${item.testName} is waiting for the patient to decide.`, item.id)
        return { id: item.id, status: statusFor(item), submittedAt: item.submittedAt }
      },
      async decideLabSubmission(id, decision, reason) {
        const item = incoming.find(s => s.id === id)
        if (!item) throw new ApiError('VALIDATION_FAILED')
        if (item.status === 'pending_patient' && Date.now() >= Date.parse(item.submittedAt) + 7 * 24 * 60 * 60_000) {
          expireSubmission(item, Date.now())
          runQuarantineReaper(Date.now())
          throw new ApiError('SUBMISSION_EXPIRED')
        }
        if (item.status !== 'pending_patient') {
          if ((item.status === 'accepted' && decision === 'accept') || (item.status === 'declined' && decision === 'decline')) return structuredClone(item)
          throw new ApiError(item.status === 'expired' ? 'SUBMISSION_EXPIRED' : 'SUBMISSION_ALREADY_DECIDED')
        }
        if (decision === 'decline' && reason?.trim().length && reason.trim().length < 3) throw new ApiError('VALIDATION_FAILED')
        setSubmissionStatus(item, decision === 'accept' ? 'accepted' : 'declined')
        const quarantinedFile = quarantinedFiles.get(item.id)
        if (decision === 'accept' && quarantinedFile) {
          const attachmentId = item.attachments?.[0]?.id ?? crypto.randomUUID()
          medicalFiles.set(attachmentId, quarantinedFile.file)
          recordAttachments.set(item.id, item.attachments ?? [{ id: attachmentId, mimeType: quarantinedFile.file.type, fileBytes: quarantinedFile.file.size }])
          quarantinedFiles.delete(item.id)
        } else if (decision === 'decline' && quarantinedFile) {
          quarantinedFile.purgeAt = Date.now() + 24 * 60 * 60_000
        }
        if (decision === 'accept' && !currentRecords.some(r => r.id === item.id)) {
          currentRecords = [makeRecord({ id: item.id, patientId, recordType: item.type,
            recordSource: 'lab_submitted', visibility: 'private_until_shared', eventDate: item.testDate,
            title: item.title, provider: item.labName, payload: { testName: item.testName, notes: item.notes } }), ...currentRecords]
        }
        log(decision === 'accept' ? 'lab.report_accepted' : 'lab.report_declined', item.id)
        const title = decision === 'accept' ? 'Report accepted' : 'Report declined'
        const body = decision === 'accept' ? 'The report is now in your private timeline.' : 'The report will not appear in your timeline.'
        patientNotification(title, body, item.id)
        labNotification(title, `The patient ${decision === 'accept' ? 'accepted' : 'declined'} ${item.testName}.`, item.id)
        return structuredClone(item)
      },
      async cancelLabSubmission(id) {
        const item = ownSubmissions.find(s => s.id === id)
        if (!item) throw new ApiError('FORBIDDEN')
        if (item.status !== 'pending_patient') throw new ApiError('SUBMISSION_ALREADY_DECIDED')
        setSubmissionStatus(item, 'cancelled')
        const quarantinedFile = quarantinedFiles.get(id)
        if (quarantinedFile) quarantinedFile.purgeAt = Date.now()
        runQuarantineReaper(Date.now())
        log('lab.submission_cancelled', id)
      },
    },
  }

  const extras: ModuleBMockExtras = {
    patient: {
      async registerMinor(payload) {
        if (payload.identityNumber.replace(/\s/g, '') === 'DEMO-0042') throw new ApiError('VALIDATION_FAILED')
        profile = registeredProfile(payload)
        health = { ...health, emergencyContact: structuredClone(payload.emergencyContact) }
        guardianContacts.set(profile.id, {
          name: payload.guardian.name, relation: payload.guardian.relation, phone: payload.guardian.phone,
        })
        consentHistory = (['terms', 'privacy', 'emergency'] as const).map(consentType => ({
          consentType, policyVersion: 'demo-v1', grantedAt: now(),
        }))
        log('patient.minor_registered_with_guardian', profile.id)
        return { id: profile.id, carelinkId: profile.carelinkId }
      },
      async getGuardianContact(id) { return structuredClone(guardianContacts.get(id) ?? null) },
      async listConsentHistory() { return structuredClone(consentHistory) },
    },
    inbox: {
      async list() { return structuredClone(patientNotifications) },
      async markRead(id) {
        const item = patientNotifications.find(n => n.id === id)
        if (!item) throw new ApiError('VALIDATION_FAILED')
        item.readAt = now(); log('notification.read', id)
      },
      async markAllRead() { patientNotifications.forEach(n => { n.readAt ??= now() }); log('notification.read_all', patientId) },
    },
    lab: {
      async listIncoming() {
        runQuarantineReaper(Date.now())
        return structuredClone(incoming)
      },
      async listOwnSubmissions() {
        const reports = structuredClone(ownSubmissions)
        reports.forEach(report => { delete report.patientId })
        return reports
      },
      async getWorkspace() { return { name: 'City General Laboratory', location: 'Gulberg, Lahore' } },
      async listNotifications() { return structuredClone(labNotifications) },
      async markNotificationRead(id) {
        const item = labNotifications.find(notification => notification.id === id)
        if (!item) throw new ApiError('VALIDATION_FAILED')
        item.readAt = now(); log('lab.notification_read', id)
      },
      async markAllNotificationsRead() {
        labNotifications.forEach(item => { item.readAt ??= now() })
        log('lab.notifications_read_all')
      },
      async runQuarantineReaper(at) {
        const timestamp = at === undefined ? Date.now() : Date.parse(at)
        if (!Number.isFinite(timestamp)) throw new ApiError('VALIDATION_FAILED')
        runQuarantineReaper(timestamp)
      },
      getSubmissionFileState(id) {
        if (recordAttachments.has(id)) return 'stored'
        const file = quarantinedFiles.get(id)
        if (file) return file.purgeAt === null ? 'quarantined' : 'scheduled_for_purge'
        return purgedFiles.has(id) ? 'purged' : 'missing'
      },
    },
    patientHealthCard: {
      async issueToken(id) {
        if (id !== patientId) throw new ApiError('FORBIDDEN')
        if (cardToken) log('health_card.mock_token_revoked', cardToken.tokenId)
        cardToken = { tokenId: crypto.randomUUID(), token: `mock_${crypto.randomUUID()}` }
        log('health_card.mock_token_issued', cardToken.tokenId)
        return structuredClone(cardToken)
      },
      async revokeToken(id) {
        if (cardToken?.tokenId === id) cardToken = null
        log('health_card.mock_token_revoked', id)
      },
    },
    records: {
      async listAttachments(recordId) {
        const record = currentRecords.find(item => item.id === recordId && item.status === 'active')
        if (!record) throw new ApiError('VALIDATION_FAILED')
        return structuredClone(recordAttachments.get(recordId) ?? [])
      },
    },
    timelineFilterOptions: { async list() { return structuredClone(timelineFilterOptions()) } },
  }
  currentModuleBMock = {
    ...api,
    patient: { ...api.patient, ...extras.patient },
    lab: { ...api.lab, ...extras.lab },
    inbox: extras.inbox,
    timelineFilterOptions: extras.timelineFilterOptions,
    patientHealthCard: extras.patientHealthCard,
    records: { ...api.records, ...extras.records },
  }
  // Keep the shared createMockApi() surface pending until the team freezes and
  // implements the live B contract. B screens use the private adapter above.
  return pendingB
}
