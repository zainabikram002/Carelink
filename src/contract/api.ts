// Proposed v6 interfaces. RPC parameter names follow §4.4, including ctx, id and type.
import type {
  AccountStatus, AffiliationDecision, AppointmentOutcome, ContextType, ReviewDecision, UserRole,
} from './enums'
import type { UUID } from './types'
import type * as T from './types'

export interface Rpc {
  resolve_active_role: (role: UserRole) => Promise<T.RoleContext>
  switch_role_context: (role: UserRole, ctx_type: ContextType | null, ctx_id: UUID | null) => Promise<T.RoleContext>
  record_consent: (user_id: UUID, type: string, version: string) => Promise<T.Entity>
  review_verification: (kind: 'doctor' | T.OrgType, id: UUID, decision: ReviewDecision, note: string) => Promise<T.Verification>
  provision_org_user: (org_type: T.OrgType, org_id: UUID, email: string) => Promise<T.Entity>
  set_account_status: (user_id: UUID, status: AccountStatus, reason: string) => Promise<void>
  request_access: (patient_ref: string, type: 'appointment' | 'lookup', reason: string, ctx: T.Workplace) => Promise<T.AccessSession | T.Request>
  review_lookup_request: (id: UUID, decision: 'approve' | 'reject', note: string) => Promise<T.Request>
  touch_session: (session_id: UUID) => Promise<void>
  end_access_session: (session_id: UUID) => Promise<void>
  expand_emergency_access: (session_id: UUID, level: 'shared' | 'private', reason: string) => Promise<T.AccessSession>
  review_emergency_event: (id: UUID, outcome: 'reviewed_ok' | 'flagged', note: string) => Promise<void>
  issue_health_card_token: (patient_id: UUID) => Promise<T.Entity & { token: string }>
  revoke_health_card_token: (id: UUID) => Promise<void>
  resolve_health_card_token: (token: string) => Promise<{ patientRef: string }>
  verify_audit_chain: (from: T.UtcTimestamp | null, to: T.UtcTimestamp | null) => Promise<{ intact: true } | { intact: false; firstBrokenId: UUID }>
  mark_notification_read: (id: UUID) => Promise<void>
  mark_all_notifications_read: () => Promise<void>
  register_patient: (payload: T.PatientRegistration) => Promise<T.Entity & { carelinkId: string }>
  transition_minor_to_adult: (patient_id: UUID) => Promise<void>
  upsert_emergency_profile: (payload: T.HealthProfile) => Promise<T.HealthProfile>
  create_medical_record: (patient_id: UUID, type: T.RecordType, payload: T.Fields, ctx: T.Workplace) => Promise<T.Entity>
  update_medical_record: (id: UUID, payload: T.Fields, reason: string) => Promise<T.Entity>
  add_record_addendum: (original_id: UUID, payload: T.Fields) => Promise<T.Entity>
  set_record_visibility: (id: UUID, visibility: 'shared' | 'private') => Promise<void>
  quarantine_record: (id: UUID, reason: string) => Promise<void>
  submit_correction_request: (record_id: UUID, payload: T.Fields) => Promise<T.Request>
  lab_verify_patient: (carelink_id: string, confirmation: string) => Promise<{ maskedName: string; age: number }>
  decide_lab_submission: (id: UUID, decision: 'accept' | 'decline', reason?: string) => Promise<T.LabSubmission>
  cancel_lab_submission: (id: UUID) => Promise<void>
  register_doctor: (payload: T.DoctorRegistration) => Promise<{ verification: T.Verification; affiliation: T.Request | null }>
  start_handover: (affiliation_id: UUID, replacement_doctor_id: UUID, outstanding_work: string) => Promise<T.Entity>
  check_prescription_safety: (patient_id: UUID, drug: string, dose: string) => Promise<T.SafetyWarning[]>
  create_prescription: (patient_id: UUID, payload: T.Prescription, override_reason?: string) => Promise<T.Entity>
  stop_prescription: (id: UUID, reason: string) => Promise<void>
  get_active_medications: (patient_id: UUID) => Promise<T.Medication[]>
  create_report_review: (record_id: UUID, remarks: string) => Promise<T.Entity>
  create_episode: (patient_id: UUID, title: string) => Promise<T.Entity>
  add_record_to_episode: (ep_id: UUID, record_id: UUID) => Promise<void>
  respond_correction_request: (id: UUID, decision: 'accept' | 'decline', note: string) => Promise<T.Request>
  search_providers: (filters: { name?: string; specialisation?: string; location?: string }) => Promise<T.Provider[]>
  book_appointment: (slot_id: UUID, patient_id: UUID, visit_type: string, purpose: string) => Promise<T.Appointment>
  reschedule_appointment: (id: UUID, new_slot_id: UUID) => Promise<T.Appointment>
  cancel_appointment: (id: UUID, reason: string) => Promise<void>
  set_appointment_outcome: (id: UUID, outcome: AppointmentOutcome) => Promise<void>
  upsert_availability: (payload: T.Fields) => Promise<T.Entity>
  manage_hospital_slots: (op: 'create' | 'edit' | 'delete', payload: T.Fields) => Promise<void>
  submit_affiliation_request: (hospital_id: UUID, info: T.Fields) => Promise<T.Request>
  respond_affiliation_info: (id: UUID, info: T.Fields) => Promise<T.Request>
  accept_hospital_invite: (id: UUID) => Promise<T.Request>
  withdraw_request: (kind: 'affiliation' | 'clinic', id: UUID) => Promise<T.Request>
  invite_doctor: (hospital_id: UUID, doctor_email: string) => Promise<T.Request>
  review_affiliation: (id: UUID, decision: AffiliationDecision, note: string) => Promise<T.Request>
  submit_clinic_application: (payload: T.Fields) => Promise<T.Request>
  review_clinic_application: (id: UUID, decision: AffiliationDecision, note: string) => Promise<T.Request>
  assisted_register_patient: (payload: T.Fields) => Promise<T.Entity>
  resolve_dispute: (id: UUID, outcome: string, note: string) => Promise<void>
  add_investigation_note: (entity_type: string, entity_id: UUID, note: string) => Promise<T.Entity>
  update_platform_setting: (key: string, value: T.Json) => Promise<void>
}

export interface ModuleA {
  auth: {
    signIn: (email: string, password: string, role: UserRole) => Promise<T.Session>
    signOut: () => Promise<void>
    requestPasswordReset: (email: string) => Promise<void>
    resetPassword: (token: string, newPassword: string) => Promise<void>
    verifyOtp: (phone: string, code: string) => Promise<void>
    getSession: () => Promise<T.Session | null>
    resolveActiveRole: Rpc['resolve_active_role']
    switchRoleContext: Rpc['switch_role_context']
    recordConsent: Rpc['record_consent']
  }
  verification: {
    reviewVerification: Rpc['review_verification']
    provisionOrgUser: Rpc['provision_org_user']
    setAccountStatus: Rpc['set_account_status']
  }
  access: {
    requestAccess: Rpc['request_access']
    reviewLookupRequest: Rpc['review_lookup_request']
    touchSession: Rpc['touch_session']
    endAccessSession: Rpc['end_access_session']
    openEmergency: (payload: T.EmergencyDeclaration) => Promise<T.AccessSession>
    expandEmergencyAccess: Rpc['expand_emergency_access']
    reviewEmergencyEvent: Rpc['review_emergency_event']
  }
  healthCard: {
    issueHealthCardToken: Rpc['issue_health_card_token']
    revokeHealthCardToken: Rpc['revoke_health_card_token']
    resolveHealthCardToken: Rpc['resolve_health_card_token']
  }
  audit: {
    verifyAuditChain: Rpc['verify_audit_chain']
  }
  notifications: {
    list: () => Promise<T.Notification[]>
    markNotificationRead: Rpc['mark_notification_read']
    markAllNotificationsRead: Rpc['mark_all_notifications_read']
  }
}

export interface ModuleB {
  patient: {
    registerPatient: Rpc['register_patient']
    transitionMinorToAdult: Rpc['transition_minor_to_adult']
    getProfile: () => Promise<T.PatientProfile>
    updateProfile: (fields: Partial<Omit<T.PatientProfile, 'id' | 'carelinkId'>>) => Promise<T.PatientProfile>
    getOverview: () => Promise<T.PatientOverview>
    getHealthProfile: () => Promise<T.HealthProfile>
    upsertEmergencyProfile: Rpc['upsert_emergency_profile']
    getAccessActivity: () => Promise<T.AccessActivity[]>
  }
  records: {
    createMedicalRecord: Rpc['create_medical_record']
    updateMedicalRecord: Rpc['update_medical_record']
    addRecordAddendum: Rpc['add_record_addendum']
    setRecordVisibility: Rpc['set_record_visibility']
    quarantineRecord: Rpc['quarantine_record']
    submitCorrectionRequest: Rpc['submit_correction_request']
    listTimeline: (filters: T.TimelineFilters, page: number) => Promise<{ items: T.TimelineItem[]; total: number }>
    getRecord: (id: UUID) => Promise<T.MedicalRecord>
    getSignedFileUrl: (attachmentId: UUID) => Promise<{ url: string; expiresAt: T.UtcTimestamp }>
    uploadExternal: (payload: T.ReportUpload & { title: string; labName: string; description: string }) => Promise<T.Entity>
    listDoctorTimeline: (patientId: UUID, filters: T.TimelineFilters, page: number) => Promise<{ items: T.TimelineItem[]; total: number }>
    getEmergencySummary: (patientId: UUID) => Promise<T.HealthProfile & { diagnoses: string[] }>
  }
  lab: {
    labVerifyPatient: Rpc['lab_verify_patient']
    submit: (payload: T.ReportUpload & { carelinkId: string; type: 'lab' | 'imaging'; notes?: string }) => Promise<T.LabSubmission>
    decideLabSubmission: Rpc['decide_lab_submission']
    cancelLabSubmission: Rpc['cancel_lab_submission']
  }
}

export interface ModuleC {
  doctor: {
    registerDoctor: Rpc['register_doctor']
    startHandover: Rpc['start_handover']
  }
  clinical: {
    checkPrescriptionSafety: Rpc['check_prescription_safety']
    createPrescription: Rpc['create_prescription']
    stopPrescription: Rpc['stop_prescription']
    getActiveMedications: Rpc['get_active_medications']
    createReportReview: Rpc['create_report_review']
    createEpisode: Rpc['create_episode']
    addRecordToEpisode: Rpc['add_record_to_episode']
    respondCorrectionRequest: Rpc['respond_correction_request']
  }
  booking: {
    searchProviders: Rpc['search_providers']
    bookAppointment: Rpc['book_appointment']
    rescheduleAppointment: Rpc['reschedule_appointment']
    cancelAppointment: Rpc['cancel_appointment']
    setAppointmentOutcome: Rpc['set_appointment_outcome']
    upsertAvailability: Rpc['upsert_availability']
    manageHospitalSlots: Rpc['manage_hospital_slots']
  }
}

export interface ModuleD {
  affiliations: {
    submitAffiliationRequest: Rpc['submit_affiliation_request']
    respondAffiliationInfo: Rpc['respond_affiliation_info']
    acceptHospitalInvite: Rpc['accept_hospital_invite']
    withdrawRequest: Rpc['withdraw_request']
    inviteDoctor: Rpc['invite_doctor']
    reviewAffiliation: Rpc['review_affiliation']
    submitClinicApplication: Rpc['submit_clinic_application']
    reviewClinicApplication: Rpc['review_clinic_application']
  }
  admin: {
    assistedRegisterPatient: Rpc['assisted_register_patient']
    resolveDispute: Rpc['resolve_dispute']
    addInvestigationNote: Rpc['add_investigation_note']
    updatePlatformSetting: Rpc['update_platform_setting']
    getHospitalStats: () => Promise<Record<string, number>>
    getPlatformStats: () => Promise<Record<string, number>>
    listActivity: () => Promise<T.AuditMetadata[]>
    getEmergencyFeed: () => Promise<T.EmergencyMetadata[]>
    exportAuditCsv: (filters: T.Fields) => Promise<Blob>
  }
}

export type Api = ModuleA & ModuleB & ModuleC & ModuleD
