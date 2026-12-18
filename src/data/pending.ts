import type { ModuleA, ModuleB, ModuleC, ModuleD } from '../contract/api'

// A local development error, never a server response or a simulated success.
export class AdapterPendingError extends Error {
  constructor() {
    super('This operation is unavailable in the foundation preview.')
  }
}

async function pending(): Promise<never> {
  throw new AdapterPendingError()
}

export const pendingA: ModuleA = {
  auth: {
    signIn: pending,
    signOut: pending,
    requestPasswordReset: pending,
    resetPassword: pending,
    verifyOtp: pending,
    getSession: pending,
    resolveActiveRole: pending,
    switchRoleContext: pending,
    recordConsent: pending,
  },
  verification: {
    reviewVerification: pending,
    provisionOrgUser: pending,
    setAccountStatus: pending,
  },
  access: {
    requestAccess: pending,
    reviewLookupRequest: pending,
    touchSession: pending,
    endAccessSession: pending,
    openEmergency: pending,
    expandEmergencyAccess: pending,
    reviewEmergencyEvent: pending,
  },
  healthCard: {
    issueHealthCardToken: pending,
    revokeHealthCardToken: pending,
    resolveHealthCardToken: pending,
  },
  audit: {
    verifyAuditChain: pending,
  },
  notifications: {
    list: pending,
    markNotificationRead: pending,
    markAllNotificationsRead: pending,
  },
}

export const pendingB: ModuleB = {
  patient: {
    registerPatient: pending,
    transitionMinorToAdult: pending,
    getProfile: pending,
    updateProfile: pending,
    getOverview: pending,
    getHealthProfile: pending,
    upsertEmergencyProfile: pending,
    getAccessActivity: pending,
  },
  records: {
    createMedicalRecord: pending,
    updateMedicalRecord: pending,
    addRecordAddendum: pending,
    setRecordVisibility: pending,
    quarantineRecord: pending,
    submitCorrectionRequest: pending,
    listTimeline: pending,
    getRecord: pending,
    getSignedFileUrl: pending,
    uploadExternal: pending,
    listDoctorTimeline: pending,
    getEmergencySummary: pending,
  },
  lab: {
    labVerifyPatient: pending,
    submit: pending,
    decideLabSubmission: pending,
    cancelLabSubmission: pending,
  },
}

export const pendingC: ModuleC = {
  doctor: {
    registerDoctor: pending,
    startHandover: pending,
  },
  clinical: {
    checkPrescriptionSafety: pending,
    createPrescription: pending,
    stopPrescription: pending,
    getActiveMedications: pending,
    createReportReview: pending,
    createEpisode: pending,
    addRecordToEpisode: pending,
    respondCorrectionRequest: pending,
  },
  booking: {
    searchProviders: pending,
    bookAppointment: pending,
    rescheduleAppointment: pending,
    cancelAppointment: pending,
    setAppointmentOutcome: pending,
    upsertAvailability: pending,
    manageHospitalSlots: pending,
  },
}

export const pendingD: ModuleD = {
  affiliations: {
    submitAffiliationRequest: pending,
    respondAffiliationInfo: pending,
    acceptHospitalInvite: pending,
    withdrawRequest: pending,
    inviteDoctor: pending,
    reviewAffiliation: pending,
    submitClinicApplication: pending,
    reviewClinicApplication: pending,
  },
  admin: {
    assistedRegisterPatient: pending,
    resolveDispute: pending,
    addInvestigationNote: pending,
    updatePlatformSetting: pending,
    getHospitalStats: pending,
    getPlatformStats: pending,
    listActivity: pending,
    getEmergencyFeed: pending,
    exportAuditCsv: pending,
  },
}
