import type { AccountStatus, RequestStatus, UserRole, VerificationStatus } from '../../contract/enums'

// One deterministic namespace per entity kind. Append IDs, never renumber them.
function id(kind: number, sequence: number) {
  return `00000000-0000-4000-8000-${String(kind).padStart(4, '0')}${String(sequence).padStart(8, '0')}`
}

function ids(kind: number, count: number) {
  return Array.from({ length: count }, (_, i) => id(kind, i + 1))
}

const hospital = (n: number, name: string, status: VerificationStatus = 'approved') =>
  ({ id: id(1, n), name, status })
const lab = (n: number, name: string, status: VerificationStatus = 'approved') =>
  ({ id: id(2, n), name, status })
const patient = (n: number, name: string, carelinkId: string) =>
  ({ id: id(3, n), userId: id(4, n), name, carelinkId })
const doctor = (n: number, name: string, licence: VerificationStatus = 'approved') =>
  ({ id: id(5, n), userId: id(6, n), name, licence })

const city = hospital(1, 'City General')
const central = hospital(2, 'Central Hospital')
const district = hospital(3, 'North District')
const hospitals = [city, central, district]
const labs = [lab(1, 'City General Laboratory'), lab(2, 'Northside Diagnostic Lab')]
const amina = patient(1, 'Amina Yusuf', 'CL-DEMO-0042')
const samira = doctor(1, 'Dr. Samira Khan')
const patients = [
  amina, patient(2, 'Sara Ali', 'CL-DEMO-0043'), patient(3, 'Omar Noor', 'CL-DEMO-0044'),
  patient(4, 'Farah Aziz', 'CL-DEMO-0045'), patient(5, 'Bilal Shah', 'CL-DEMO-0046'),
]
const doctors = [
  samira, doctor(2, 'Dr. Adeel Abbas', 'pending'), doctor(3, 'Dr. Noor Aziz'),
  doctor(4, 'Dr. Raza Ali'), doctor(5, 'Dr. Iman Farooq'), doctor(6, 'Dr. Hina Khan'),
]

function account(userId: string, role: UserRole, alias: string, ctxId: string | null = null,
  status: AccountStatus = 'active') {
  return { userId, role, ctxId, email: `${alias}@carelink.invalid`, status }
}

const affiliations: [number, number, RequestStatus][] = [
  [1, 1, 'approved'], [1, 2, 'approved'], [2, 1, 'pending'], [2, 2, 'approved'],
  [2, 3, 'pending'], [3, 1, 'pending'], [3, 2, 'pending'], [3, 3, 'info_requested'],
  [4, 1, 'suspended'], [4, 2, 'pending'], [4, 3, 'pending'], [5, 1, 'rejected'],
  [5, 2, 'ended'], [5, 3, 'pending'], [6, 1, 'withdrawn'], [6, 2, 'pending'],
]

const baseline = {
  now: '2026-12-18T05:00:00Z',
  mockOtp: '123456',
  mockPassword: 'CareLink!Demo26',
  amina, samira, city, central, hospitals, labs, patients, doctors,
  clinic: { id: id(7, 1), name: 'West End Clinic', doctorId: samira.id, status: 'approved' },
  accounts: [
    account(id(8, 1), 'main_admin', 'admin'),
    ...hospitals.map((h, i) => account(id(9, i + 1), 'hospital_admin', `hospital${i + 1}`, h.id)),
    ...labs.map((l, i) => account(id(10, i + 1), 'lab_staff', `lab${i + 1}`, l.id)),
    ...patients.map((p, i) => account(p.userId, 'patient', i ? `patient${i + 1}` : 'amina')),
    ...doctors.map((d, i) => account(d.userId, 'doctor', i ? `doctor${i + 1}` : 'samira')),
  ],
  affiliations: affiliations.map(([d, h, status], i) => ({
    id: id(11, i + 1), doctorId: id(5, d), hospitalId: id(1, h), status,
  })),
  // Reserved IDs, not completed module data or a live seed.
  emergencyEvents: ids(12, 2).map((eventId, i) => ({
    id: eventId, sessionId: id(13, i + 1), doctorUserId: samira.userId, patientId: amina.id,
  })),
  appointmentSessionId: id(13, 3),
  health: { patientId: amina.id, bloodGroup: 'O-negative', allergy: 'penicillin', severity: 'severe' },
  recordIds: ids(14, 12),
  privateRecordIds: [id(14, 11), id(14, 12)],
  pendingLabSubmissionIds: ids(15, 3),
  notificationIds: ids(16, 5),
  slots: ids(17, 7).map((slotId, i) => ({
    id: slotId, doctorId: samira.id, ctx: { type: 'hospital', id: city.id },
    startsAt: `2026-12-${18 + i}T06:00:00Z`, endsAt: `2026-12-${18 + i}T06:30:00Z`,
  })),
  pendingClinicApplicationIds: ids(18, 3),
  approvedClinicApplicationId: id(18, 4),
  pendingHospital: hospital(4, 'Harbour Hospital', 'pending'),
  pendingLabs: [lab(3, 'City Diagnostics', 'pending'), lab(4, 'West End Lab', 'pending')],
  auditIds: ids(19, 40),
  flagIds: ids(20, 2),
  disputeId: id(21, 1),
}

// Each mock/test can start from a clean copy. Aliases remain linked inside one snapshot.
export function createFixtures() {
  return structuredClone(baseline)
}
