/**
 * Module D types. PROPOSED additions to /src/contract (not frozen, not merged by D alone).
 * See docs/D_CONTRACT_REQUESTS.md. Replace ApiError with the contract's errors.ts once it exists.
 */
export type ErrorCode =
  | 'UNAUTHENTICATED' | 'FORBIDDEN' | 'NOT_VERIFIED' | 'ACCOUNT_SUSPENDED' | 'INVALID_TRANSITION'
  | 'DUPLICATE_ACTIVE_REQUEST' | 'VALIDATION_FAILED' | 'REAUTH_REQUIRED' | 'NOT_FOUND';
export class ApiError extends Error {
  constructor(public code: ErrorCode, message?: string) { super(message ?? code); this.name = 'ApiError'; }
}
export type RequestStatus = 'pending' | 'info_requested' | 'approved' | 'rejected' | 'suspended' | 'withdrawn' | 'ended';
export type AffiliationDecision = 'approve' | 'reject' | 'request_info' | 'suspend' | 'end' | 'reinstate';
export type VerificationKind = 'doctor' | 'hospital' | 'lab' | 'clinic';
export type VerificationDecision = 'approve' | 'reject' | 'request_info';

/** The signed-in person as the server would see them (from the JWT and role_assignments). */
export interface DActor { userId: string; role: 'patient' | 'doctor' | 'lab_staff' | 'hospital_admin' | 'main_admin'; hospitalId?: string }

export interface Hospital { id: string; name: string; city: string }
export interface AffiliationRow {
  id: string; hospitalId: string; doctorId: string; doctorName: string; specialisation: string;
  registrationNo: string; requestedAt: string; initiatedBy: 'doctor' | 'hospital';
  licenceStatus: 'approved' | 'pending'; status: RequestStatus; reviewNote?: string; submittedInfo: string;
}
export interface SlotRow {
  id: string; hospitalId: string; doctorId: string; doctorName: string; startsAt: string; endsAt: string;
  status: 'open' | 'booked'; bookedBy?: string /* already masked */;
}
export interface VerificationRow {
  id: string; kind: VerificationKind; name: string; detail: string; submittedAt: string; evidence: string;
  status: 'pending' | 'info_requested' | 'approved' | 'rejected'; note?: string;
}
export interface AuditRow {
  seq: number; at: string; actorRole: string; actorLabel: string; action: string; target: string;
  result: 'ok' | 'denied'; prevHash: string; rowHash: string;
}
export interface EmergencyRow {
  id: string; doctorName: string; hospitalName: string; maskedPatient: string; category: string; reason: string;
  openedAt: string; expiresAt: string; sessionStatus: 'active' | 'closed';
  review: 'awaiting_review' | 'reviewed_ok' | 'flagged'; reviewNote?: string;
}
export interface FlagRow { id: string; kind: string; detail: string; at: string; status: 'open' | 'investigating' | 'closed' }
export interface HospitalStats { affiliatedDoctors: number; activeDoctors: number; pendingAffiliations: number; todaysAppointments: number; openSlots: number; pendingLookups: number }
export interface PlatformStats { patients: number; doctors: number; hospitals: number; clinics: number; labs: number; pendingVerifications: number; activeEmergencies: number; openFlags: number }
export type ChainResult = { intact: true; checked: number } | { intact: false; checked: number; brokenAtSeq: number };

export interface DApi {
  // hospital_admin (own hospital only)
  getHospitalStats(a: DActor): Promise<HospitalStats>;
  listAffiliations(a: DActor): Promise<AffiliationRow[]>;
  reviewAffiliation(a: DActor, id: string, decision: AffiliationDecision, note?: string): Promise<AffiliationRow>;
  inviteDoctor(a: DActor, email: string): Promise<AffiliationRow>;
  listSlots(a: DActor): Promise<SlotRow[]>;
  createSlot(a: DActor, p: { doctorId: string; startsAt: string; endsAt: string }): Promise<SlotRow>;
  deleteSlot(a: DActor, id: string): Promise<void>;
  cancelBookedSlot(a: DActor, id: string, reason: string): Promise<SlotRow>;
  listHospitalDoctors(a: DActor): Promise<{ id: string; name: string }[]>;
  // main_admin
  getPlatformStats(a: DActor): Promise<PlatformStats>;
  listVerifications(a: DActor, kind: VerificationKind): Promise<VerificationRow[]>;
  reviewVerification(a: DActor, kind: VerificationKind, id: string, d: VerificationDecision, note?: string): Promise<VerificationRow>;
  listEmergencies(a: DActor): Promise<EmergencyRow[]>;
  reviewEmergencyEvent(a: DActor, id: string, outcome: 'reviewed_ok' | 'flagged', note: string): Promise<EmergencyRow>;
  subscribeEmergency(a: DActor, cb: (e: EmergencyRow) => void): () => void;
  listFlags(a: DActor): Promise<FlagRow[]>;
  listAudit(a: DActor): Promise<AuditRow[]>;
  verifyAuditChain(a: DActor): Promise<ChainResult>;
  // demo tools (fictional demo chain only; main_admin)
  demoChain(a: DActor): Promise<{ rows: AuditRow[]; result: ChainResult }>;
  demoTamper(a: DActor): Promise<void>;
  demoReset(a: DActor): Promise<void>;
  demoSimulateEmergency(a: DActor): Promise<EmergencyRow>;
}
