export const displayTimeZone = 'Asia/Karachi'

export const portalRoles = ['patient', 'doctor', 'lab_staff'] as const
export const adminRoles = ['hospital_admin', 'main_admin'] as const
export const userRoles = [...portalRoles, ...adminRoles] as const
export type UserRole = typeof userRoles[number]
export type Site = 'portal' | 'admin'
export const siteRoles = { portal: portalRoles, admin: adminRoles } as const

export const accountStatuses = ['active', 'suspended', 'inactive'] as const
export const verificationStatuses = ['pending', 'approved', 'rejected', 'info_requested'] as const
export const requestStatuses = [
  'pending', 'info_requested', 'approved', 'rejected', 'suspended', 'withdrawn', 'ended',
] as const
export const contextTypes = ['hospital', 'clinic', 'laboratory'] as const
export const accessTypes = ['appointment', 'lookup', 'emergency'] as const
export const recordSources = [
  'hospital_verified', 'clinic_verified', 'lab_submitted', 'patient_uploaded',
] as const
export const visibilities = ['shared', 'private', 'private_until_shared'] as const
export const labStatuses = [
  'pending_patient', 'accepted', 'declined', 'expired', 'cancelled', 'failed',
] as const
export const emergencyReviews = ['awaiting_review', 'reviewed_ok', 'flagged'] as const

export type AccountStatus = typeof accountStatuses[number]
export type VerificationStatus = typeof verificationStatuses[number]
export type RequestStatus = typeof requestStatuses[number]
export type ContextType = typeof contextTypes[number]
export type AccessType = typeof accessTypes[number]
export type RecordSource = typeof recordSources[number]
export type Visibility = typeof visibilities[number]
export type LabStatus = typeof labStatuses[number]
export type EmergencyReview = typeof emergencyReviews[number]
export type ReviewDecision = 'approve' | 'reject' | 'request_info'
export type AffiliationDecision = ReviewDecision | 'suspend' | 'end' | 'reinstate'
export type AppointmentOutcome = 'completed' | 'no_show'
