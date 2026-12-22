import { expect, test, vi } from 'vitest'
import { createSharedC } from '../src/data/supabase/c'
import { createMockCWorkspace } from '../src/data/mock/c'
import { createMockAuth } from '../src/data/mock/auth'
import { createFixtures } from '../src/data/mock/fixtures'
import { createScopedPatientReads, createScopedClinicalPort, openBookedAppointment } from '../src/areas/doctor/backend/shared-workplace-port'
import { pendingA, pendingD } from '../src/data/pending'
import type { AccessSession, Session } from '../src/contract/types'
import type { CareRoute } from '../src/areas/doctor/clinical'
import { createSharedDoctorProfilePort } from '../src/areas/doctor/backend/shared-profile-port'
import { createSharedEmergencyPort } from '../src/areas/doctor/backend/shared-emergency-port'
import { doctorEmergencyActions } from '../src/data/doctor-emergency'
import type { ConsultationDraft } from '../src/areas/doctor/clinical-actions'

const f = createFixtures()
const ctx = { type: 'hospital' as const, id: f.city.id }
const visit = { id: 'visit1', slotId: 'slot1', patientId: f.amina.id, doctorId: f.samira.id,
  locationId: f.city.id, visitType: 'Consultation', purpose: 'Demo', status: 'booked' }
const reply = (data: unknown) => ({ data, error: null })
const prescription = { drug: 'sample-other', strength: 'demo', dose: 'demo', route: 'demo', frequency: 'demo', duration: 'demo', instructions: '', startDate: '2026-12-20' }
const provider = { doctorId: f.samira.id, name: f.samira.name, specialty: 'Orthopaedics',
  location: { id: f.city.id, kind: 'hospital', name: f.city.name }, approved: true, active: true }

test('shared booking maps approved directory filters and no actor', async () => {
  const rpc = vi.fn(async () => reply([provider, { ...provider, approved: false }, { ...provider, location: { ...provider.location, name: 'Other' } }]))
  const api = createSharedC(rpc)
  expect(await api.booking.searchProviders({ name: 'Samira', specialisation: 'Orthopaedics', location: 'City' }))
    .toEqual([{ id: f.samira.id, fullName: f.samira.name, specialisation: 'Orthopaedics', workplace: ctx }])
  expect(rpc).toHaveBeenCalledWith('search_providers', { filters: { query: 'Samira', specialty: 'Orthopaedics' } })
})
test('shared booking validates mutation receipt and preserves contention code', async () => {
  const rpc = vi.fn().mockResolvedValueOnce(reply(visit)).mockResolvedValueOnce(reply({ ...visit, patientId: 'wrong' }))
    .mockResolvedValueOnce({ data: null, error: { message: 'SLOT_TAKEN' } })
  const api = createSharedC(rpc)
  expect(await api.booking.bookAppointment('slot1', f.amina.id, 'Consultation', 'Demo')).toEqual({ id: visit.id, slotId: visit.slotId, patientId: visit.patientId, status: 'booked' })
  expect(rpc).toHaveBeenNthCalledWith(1, 'book_appointment', { slot_id: 'slot1', patient_id: f.amina.id, visit_type: 'Consultation', purpose: 'Demo' })
  await expect(api.booking.bookAppointment('slot1', f.amina.id, 'Consultation', 'Demo')).rejects.toThrow()
  await expect(api.booking.bookAppointment('slot1', f.amina.id, 'Consultation', 'Demo')).rejects.toMatchObject({ code: 'SLOT_TAKEN' })
  expect(rpc).toHaveBeenCalledTimes(3)
})
test('slot payload maps shared ctx without changing actor; cancel and outcome confirm status', async () => {
  const rpc = vi.fn().mockResolvedValueOnce(reply({ id: 'slot1' })).mockResolvedValueOnce(reply({ ...visit, status: 'cancelled' }))
    .mockResolvedValueOnce(reply({ ...visit, status: 'booked' }))
  const api = createSharedC(rpc)
  expect(await api.booking.upsertAvailability({ id: 'slot1', doctorId: f.samira.id, ctx })).toEqual({ id: 'slot1' })
  expect(rpc).toHaveBeenNthCalledWith(1, 'upsert_availability', { payload: { id: 'slot1', doctorId: f.samira.id, locationId: ctx.id } })
  await api.booking.cancelAppointment(visit.id, 'Cancelled')
  await expect(api.booking.setAppointmentOutcome(visit.id, 'completed')).rejects.toThrow()
})
test('clinical adapter keeps severe override, maps projected medications, refuses malformed safety response', async () => {
  const rpc = vi.fn().mockResolvedValueOnce(reply([{ severity: 'severe', message: 'Demo warning' }]))
    .mockResolvedValueOnce({ data: null, error: { message: 'OVERRIDE_REQUIRED' } })
    .mockResolvedValueOnce(reply({ id: 'rx', status: 'active' }))
    .mockResolvedValueOnce(reply([{ drug: 'Demo', strength: 'a', dose: 'b', route: 'c', frequency: 'd', status: 'active' }]))
    .mockResolvedValueOnce(reply(null))
  const api = createSharedC(rpc)
  expect(await api.clinical.checkPrescriptionSafety(f.amina.id, 'sample-other', 'demo')).toEqual([{ severity: 'severe', message: 'Demo warning' }])
  await expect(api.clinical.createPrescription(f.amina.id, prescription)).rejects.toMatchObject({ code: 'SAFETY_OVERRIDE_REQUIRED' })
  expect(await api.clinical.createPrescription(f.amina.id, prescription, '  Demo explicit reason  ')).toEqual({ id: 'rx' })
  expect(rpc).toHaveBeenNthCalledWith(3, 'create_prescription', { patient_id: f.amina.id, payload: prescription, override_reason: 'Demo explicit reason' })
  expect(await api.clinical.getActiveMedications(f.amina.id)).toEqual([{ name: 'Demo', source: 'doctor', details: 'a · b · c · d' }])
  await expect(api.clinical.checkPrescriptionSafety(f.amina.id, 'sample-other', 'demo')).rejects.toThrow()
})
test('gated operations never invoke a live RPC; unknown SQL text stays private', async () => {
  const rpc = vi.fn(async () => ({ data: null, error: { message: 'private sql detail' } }))
  const api = createSharedC(rpc)
  await expect(api.booking.rescheduleAppointment('visit1', 'slot2')).rejects.toThrow('unavailable')
  await expect(api.clinical.createEpisode(f.amina.id, 'Demo')).rejects.toThrow('unavailable')
  expect(rpc).not.toHaveBeenCalled()
  await expect(api.booking.searchProviders({})).rejects.toThrow('could not be confirmed')
  expect(rpc).toHaveBeenCalledTimes(1)
})
test('A-injected mock rejects unauthenticated and shares booking across patient and doctor switch', async () => {
  const { auth } = createMockAuth('portal')
  const { api, booking } = createMockCWorkspace(auth, () => new Date(f.now))
  await expect(api.booking.searchProviders({})).rejects.toMatchObject({ code: 'UNAUTHENTICATED' })
  await expect(api.clinical.getActiveMedications(f.amina.id)).rejects.toMatchObject({ code: 'UNAUTHENTICATED' })
  await auth.signIn('amina@carelink.invalid', f.mockPassword, 'patient')
  const slots = await booking.listSlots(f.samira.id, ctx.id)
  const first = slots[0]!
  expect(first).toBeDefined()
  await expect(api.booking.bookAppointment(first.id, f.patients[1]!.id, 'Consultation', 'Demo')).rejects.toMatchObject({ code: 'FORBIDDEN' })
  const saved = await api.booking.bookAppointment(first.id, f.amina.id, 'Consultation', 'Demo')
  await expect(api.booking.bookAppointment(first.id, f.amina.id, 'Consultation', 'Demo')).rejects.toMatchObject({ code: 'SLOT_TAKEN' })
  await auth.signOut()
  await auth.signIn('samira@carelink.invalid', f.mockPassword, 'doctor')
  await expect(booking.listAppointments()).rejects.toMatchObject({ code: 'FORBIDDEN' })
  await auth.switchRoleContext('doctor', 'hospital', f.central.id)
  expect(await booking.listAppointments()).toEqual([])
  await auth.switchRoleContext('doctor', ctx.type, ctx.id)
  expect((await booking.listAppointments()).map(a => a.id)).toEqual([saved.id])
  await api.booking.cancelAppointment(saved.id, 'Demo cancellation')
  await auth.signOut()
  await auth.signIn('amina@carelink.invalid', f.mockPassword, 'patient')
  expect((await booking.listAppointments())[0]?.status).toBe('cancelled')
})
const now = Date.parse('2026-12-20T05:00:00Z')
const until = new Date(now + 60_000).toISOString()
const route: CareRoute = { id: 'session1', patientId: f.amina.id, workplaceId: ctx.id, accessType: 'appointment', active: true, expiresAt: until, label: 'Amina', maskedRef: 'Demo', visit: 'Demo' }
const session: Session = { active: { role: 'doctor', ctxType: ctx.type, ctxId: ctx.id, accountStatus: 'active', userId: f.samira.userId }, roles: ['doctor'], expiresAt: until }
const access: AccessSession = { id: route.id, patientId: route.patientId, type: 'appointment', scope: 'shared', ctx, doctorUserId: f.samira.userId, expiresAt: until }
test('appointment uses A access RPC and rejects wrong patient, wrong workplace, stale access', async () => {
  const requestAccess = vi.fn().mockResolvedValueOnce(access).mockResolvedValueOnce({ ...access, patientId: 'wrong' })
    .mockResolvedValueOnce({ ...access, ctx: { ...ctx, id: 'wrong' } }).mockResolvedValueOnce({ ...access, expiresAt: new Date(now).toISOString() })
  const api = { auth: { ...pendingA.auth, getSession: async () => session }, access: { ...pendingA.access, requestAccess } }
  expect(await openBookedAppointment(api, visit.id, route.patientId, ctx, () => now)).toEqual(access)
  expect(requestAccess).toHaveBeenCalledWith(visit.id, 'appointment', 'Scheduled consultation', ctx)
  for (let i = 0; i < 3; i++) await expect(openBookedAppointment(api, visit.id, route.patientId, ctx, () => now)).rejects.toMatchObject({ code: 'FORBIDDEN' })
})
test('a replaced doctor cannot request an appointment grant from the old chart route', async () => {
  const requestAccess = vi.fn().mockResolvedValue(access)
  const api = { auth: { ...pendingA.auth, getSession: async () => session }, access: { ...pendingA.access, requestAccess } }
  await expect(openBookedAppointment(api, visit.id, route.patientId, ctx, () => now, 'different-doctor'))
    .rejects.toMatchObject({ code: 'FORBIDDEN' })
  expect(requestAccess).not.toHaveBeenCalled()
})
test('clinical chart actions send the exact appointment grant and never use a workplace-only fallback', async () => {
  let clock = now
  let signedIn: Session = session
  const rpc = vi.fn(async (_name: string, args?: Record<string, unknown>) =>
    reply(args?.action === 'active_medications' ? [] : { id: 'record' }))
  const api = { auth: { ...pendingA.auth, getSession: async () => signedIn } }
  const port = createScopedClinicalPort(api, route, ctx, session.active.userId, rpc, () => clock)
  const draft: ConsultationDraft = { date: '2026-12-20', chiefComplaint: 'demo', findings: 'demo', examination: 'demo', assessment: 'demo', plan: 'demo' }
  const context = { sessionId: route.id, workplaceId: ctx.id }
  await port.consultation(route.patientId, draft, context)
  expect(rpc).toHaveBeenLastCalledWith('c_appointment_clinical_action',
    { patient_id: route.patientId, session_id: route.id, action: 'consultation', payload: draft })
  const diagnosis = { date: draft.date, name: 'Fictional', description: 'demo', icd10: '', consultationId: 'record', bodyRegion: '', remarks: '' }
  await port.diagnosis(route.patientId, diagnosis, context)
  expect(rpc).toHaveBeenLastCalledWith('c_appointment_clinical_action',
    { patient_id: route.patientId, session_id: route.id, action: 'diagnosis', payload: diagnosis })
  await port.review('report', '  fictional remarks  ')
  expect(rpc).toHaveBeenLastCalledWith('c_appointment_clinical_action',
    { patient_id: route.patientId, session_id: route.id, action: 'report_review', payload: { recordId: 'report', remarks: 'fictional remarks' } })
  expect(await port.listActive(route.patientId)).toEqual([])
  expect(rpc).toHaveBeenLastCalledWith('c_appointment_clinical_action',
    { patient_id: route.patientId, session_id: route.id, action: 'active_medications', payload: {} })
  await expect(port.consultation(route.patientId, draft, {...context, sessionId: 'old'})).rejects.toMatchObject({ code: 'FORBIDDEN' })
  await expect(port.listActive('wrong')).rejects.toMatchObject({ code: 'FORBIDDEN' })
  await expect(port.checkPrescription(route.patientId, 'sample', 'demo')).rejects.toMatchObject({ code: 'FORBIDDEN' })
  await expect(port.prescribe(route.patientId, prescription, '')).rejects.toMatchObject({ code: 'FORBIDDEN' })
  await expect(port.stop('rx', 'demo')).rejects.toMatchObject({ code: 'FORBIDDEN' })
  signedIn = { ...session, active: { ...session.active, userId: 'different' } }
  await expect(port.review('report', 'demo')).rejects.toMatchObject({ code: 'FORBIDDEN' })
  signedIn = session
  clock = Date.parse(until)
  await expect(port.listActive(route.patientId)).rejects.toMatchObject({ code: 'FORBIDDEN' })
  expect(rpc).toHaveBeenCalledTimes(4)
})

test('clinical actions fail closed on server denial and a late account replacement', async () => {
  let signedIn = session
  const lock = vi.fn()
  const api = { auth: { ...pendingA.auth, getSession: async () => signedIn } }
  const rpc = vi.fn().mockResolvedValueOnce({data:null,error:{message:'NO_ACTIVE_SESSION'}})
    .mockImplementationOnce(async () => {
      signedIn = {...session,active:{...session.active,role:'doctor',ctxType:'hospital',ctxId:'different'}}
      return reply([])
    })
  const port = createScopedClinicalPort(api, route, ctx, session.active.userId, rpc, () => now, lock)
  await expect(port.review('report','demo')).rejects.toThrow()
  await expect(port.listActive(route.patientId)).rejects.toMatchObject({code:'FORBIDDEN'})
  expect(lock).toHaveBeenCalledTimes(2)
  expect(rpc).toHaveBeenCalledTimes(2)
})

test('slot adapter strips caller actor fields, and rejects a conflicting workplace', async () => {
  const rpc = vi.fn(async () => reply({ id: 'slot1' }))
  const api = createSharedC(rpc)
  await api.booking.manageHospitalSlots('edit', { id: 'slot1', doctorId: f.samira.id, ctx, actor: 'forged' })
  expect(rpc).toHaveBeenCalledWith('manage_hospital_slots', { op: 'edit', payload: { id: 'slot1', doctorId: f.samira.id, locationId: ctx.id } })
  await expect(api.booking.upsertAvailability({ doctorId: f.samira.id, ctx, locationId: 'wrong' })).rejects.toMatchObject({ code: 'VALIDATION_FAILED' })
  expect(rpc).toHaveBeenCalledTimes(1)
})

test('affiliation uses D shared API and never assumes approval', async () => {
  const submitAffiliationRequest = vi.fn().mockResolvedValueOnce({ id: 'application', status: 'pending' }).mockResolvedValueOnce(null)
  const port = createSharedDoctorProfilePort({ ...pendingD.affiliations, submitAffiliationRequest },
    { getProfile: vi.fn(), listHospitals: vi.fn() })
  await port.submitAffiliation(ctx.id, ' Orthopaedics ')
  expect(submitAffiliationRequest).toHaveBeenCalledWith(ctx.id, { department: 'Orthopaedics' })
  await expect(port.submitAffiliation(ctx.id, 'Orthopaedics')).rejects.toThrow('could not be confirmed')
})

test('emergency delegates opening and private reauthentication to A, strips reports before expansion', async () => {
  const openEmergency = vi.fn().mockResolvedValue({ ...access, type: 'emergency', scope: 'summary' })
  const expandPrivate = vi.fn().mockResolvedValue(undefined)
  const requestPassword = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce('fictional-reauth')
  const actions = doctorEmergencyActions(
    { auth: { ...pendingA.auth, getSession: async () => session }, access: { ...pendingA.access, openEmergency }, healthCard: pendingA.healthCard },
    { expandPrivate, submitOutcome: vi.fn() }, requestPassword)
  const summary = { bloodGroup: null, allergies: [], chronicConditions: [], currentMedications: [], implants: [],
    organDonor: null, emergencyContact: null, recentSharedDiagnoses: [] }
  const port = createSharedEmergencyPort(actions, {
    matchCareLinkId: vi.fn().mockResolvedValue({ patientRef: 'ref', maskedRef: 'Masked' }),
    load: vi.fn().mockResolvedValue({ status: 'active', sessionId: access.id, patientRef: 'ref', maskedRef: 'Masked', workplaceId: ctx.id,
      expiresAt: until, level: 'summary', summary, records: [{ id: 'r', title: 'Private', date: until, visibility: 'private', category: 'lab' }] }),
    recover: vi.fn().mockResolvedValue({ status: 'active', sessionId: access.id, patientRef: 'ref', maskedRef: 'Masked', workplaceId: ctx.id,
      expiresAt: until, level: 'summary', summary, records: [{ id: 'r', title: 'Private', date: until, visibility: 'private', category: 'lab' }] }),
  })
  const input = { patientRef: 'ref', category: 'critical_trauma' as const, reason: 'Fictional test with a detailed reason', acknowledged: true as const }
  expect(await port.matchCareLinkId('DEMO','+923000000000')).toEqual({ patientRef: 'ref', maskedRef: 'Masked' })
  expect(await port.open(input)).toEqual({ sessionId: access.id, patientRef: access.patientId })
  expect(openEmergency).toHaveBeenCalledWith({ ...input, ctx })
  expect(await port.load(access.id)).toMatchObject({ level: 'summary', records: [] })
  await expect(port.load('wrong')).rejects.toThrow('Session could not be confirmed')
  await expect(port.expandPrivate(access.id, 'lab', input.reason)).rejects.toMatchObject({ code: 'REAUTH_REQUIRED' })
  expect(expandPrivate).not.toHaveBeenCalled()
  await port.expandPrivate(access.id, 'lab', input.reason)
  expect(expandPrivate).toHaveBeenCalledWith(access.id, 'lab', input.reason, 'fictional-reauth')
})

test('chart binds the exact patient and session and discards results after account changes', async () => {
  let current = session
  const api = { auth: { ...pendingA.auth, getSession: async () => current } }
  const result = { data: { route, records: [] }, error: null }
  const rpc = vi.fn().mockResolvedValue(result)
  const reads = createScopedPatientReads(api, route, ctx, session.active.userId, rpc, () => now)
  expect((await reads.chart()).records).toEqual([])
  expect(rpc).toHaveBeenCalledWith('c_get_patient_chart', { patient_id: route.patientId, session_id: route.id })
  rpc.mockImplementationOnce(async () => {
    current = { ...session, active: { ...session.active, userId: 'other' } }
    return result
  })
  await expect(reads.chart()).rejects.toMatchObject({ code: 'FORBIDDEN' })
  await expect(reads.loadRecordDetail('record')).rejects.toMatchObject({ code: 'FORBIDDEN' })
  expect(rpc).toHaveBeenCalledTimes(2)
})
