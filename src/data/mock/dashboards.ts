import { createFixtures } from "./fixtures"
/**
 * Module D mock adapter. Implements DApi against in-memory fixtures. DEVELOPMENT ONLY: it is labelled as mock in the UI,
 * and the live demo must use src/data/supabase/d.ts with real RLS checks. Core identities come from the shared fixture file.
 */
import { ApiError, type AffiliationRow, type AuditRow, type ChainResult, type DActor, type DApi, type EmergencyRow, type FlagRow, type Hospital, type SlotRow, type VerificationRow } from '../d-types';
import { NOTE_REQUIRED, isActiveRequest, nextStatus } from '../../areas/shared/affiliationMachine';
import { maskCarelinkId, maskName } from '../../ui/mask';

const fx = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const fixtures = createFixtures()
const adminId = (ctxId: string | null) => fixtures.accounts.find(a => a.ctxId === ctxId && a.role === (ctxId ? "hospital_admin" : "main_admin"))!.userId
export const D_IDS = { h1: fixtures.city.id, h2: fixtures.central.id, h3: fixtures.hospitals[2]!.id, samira: fixtures.samira.id, mainAdmin: adminId(null), hospitalAdmin1: adminId(fixtures.city.id) };
export const D_ACTORS = {
  hospital1: { userId: D_IDS.hospitalAdmin1, role: 'hospital_admin', hospitalId: D_IDS.h1 } as DActor,
  hospital2: { userId: adminId(D_IDS.h2), role: 'hospital_admin', hospitalId: D_IDS.h2 } as DActor,
  main: { userId: D_IDS.mainAdmin, role: 'main_admin' } as DActor,
};
const HOSPITALS: Hospital[] = [
  { id: D_IDS.h1, name: 'City General', city: 'Lahore' }, { id: D_IDS.h2, name: 'Central Hospital', city: 'Karachi' }, { id: D_IDS.h3, name: 'North District', city: 'Islamabad' },
];
const hospName = (id: string) => HOSPITALS.find((h) => h.id === id)?.name ?? 'Unknown';

// ---- tamper-evident chain (SHA-256 over previous hash + canonical row) ----
const GENESIS = '0'.repeat(64);
const sha = async (s: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('');
type Raw = Omit<AuditRow, 'prevHash' | 'rowHash'>;
const canon = (r: Raw) => JSON.stringify([r.seq, r.at, r.actorRole, r.actorLabel, r.action, r.target, r.result]);
const link = async (prev: string, r: Raw): Promise<AuditRow> => ({ ...r, prevHash: prev, rowHash: await sha(prev + '|' + canon(r)) });
async function checkChain(rows: AuditRow[]): Promise<ChainResult> {
  let prev = GENESIS;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]!;
    if (r.prevHash !== prev || (await sha(prev + '|' + canon(r))) !== r.rowHash) return { intact: false, checked: i, brokenAtSeq: r.seq };
    prev = r.rowHash;
  }
  return { intact: true, checked: rows.length };
}
async function buildChain(raws: Raw[]): Promise<AuditRow[]> { const out: AuditRow[] = []; let prev = GENESIS; for (const r of raws) { const row = await link(prev, r); out.push(row); prev = row.rowHash; } return out; }

// ---- fixtures ----
interface Doc { id: string; name: string; email: string; specialisation: string; reg: string; licence: 'approved' | 'pending' }
interface State { docs: Doc[]; affs: AffiliationRow[]; slots: SlotRow[]; verifs: VerificationRow[]; emerg: EmergencyRow[]; flags: FlagRow[]; audit: AuditRow[]; demo: AuditRow[] }
const iso = (offsetMs: number) => new Date(Date.now() + offsetMs).toISOString();
const H = 3600e3, DAY = 24 * H;

async function makeDemoChain(): Promise<AuditRow[]> {
  const t = ['auth.login', 'access.session_opened', 'record.created', 'access.session_ended', 'emergency.open', 'emergency.reviewed'];
  return buildChain(t.map((action, i) => ({ seq: i + 1, at: iso(-(t.length - i) * H), actorRole: i % 2 ? 'doctor' : 'patient', actorLabel: 'Demo user', action, target: 'Fictional demo entry', result: 'ok' as const })));
}
const clinicOwners = new Map<string,string>()
async function makeState(): Promise<State> {
  fixtures.pendingClinicApplicationIds.forEach((id,i)=>clinicOwners.set(id,i===0?fixtures.samira.id:fixtures.doctors[2]!.id))
  const docs: Doc[] = fixtures.doctors.map((doctor,i) => ({
    id:doctor.id, name:doctor.name, email: fixtures.accounts.find(a=>a.userId===doctor.userId)!.email,
    licence:doctor.licence==='approved'?'approved':'pending',
    specialisation:['Orthopaedics','Cardiology','Neurology','Paediatrics','ENT','Dermatology'][i]!,
    reg:'PMDC-FX-'+(10001+i),
  }))
  const affs: AffiliationRow[] = fixtures.affiliations.filter(a=>isActiveRequest(a.status)).map((a,i)=>{
    const d=docs.find(x=>x.id===a.doctorId)!
    return {...a,doctorName:d.name,specialisation:d.specialisation,registrationNo:d.reg,
      requestedAt:iso(-(i+1)*DAY),initiatedBy:'doctor',licenceStatus:d.licence,
      submittedInfo:'Requests a '+d.specialisation+' clinic day at '+hospName(a.hospitalId)}
  })
  const slots: SlotRow[] = fixtures.slots.map((slot,i)=>({
    id:slot.id,hospitalId:slot.ctx.id,doctorId:slot.doctorId,doctorName:fixtures.samira.name,
    startsAt:slot.startsAt,endsAt:slot.endsAt,status:i===0?'booked':'open',
    bookedBy:i===0?maskName(fixtures.amina.name):undefined,
  }))
  const v = (n: number, kind: VerificationRow['kind'], name: string, detail: string, evidence: string, days: number): VerificationRow =>
    ({ id: kind==='clinic'?fixtures.pendingClinicApplicationIds[n-7]!:fx(0x500+n), kind, name, detail, evidence, submittedAt: iso(-days * DAY), status: 'pending' });
  const verifs = [
    v(1, 'doctor', 'Dr. Adeel Abbas', 'Cardiology · PMDC-FX-10002', 'Licence and degree (fictional placeholder)', 1), v(2, 'doctor', 'Dr. Nadia Hussain', 'Dermatology · PMDC-FX-10861', 'Licence and degree (fictional placeholder)', 2),
    v(3, 'doctor', 'Dr. Imran Qadir', 'Cardiology · PMDC-FX-11305', 'Licence and degree (fictional placeholder)', 3),
    v(4, 'hospital', 'Harbour Hospital', 'Lahore · registration FX-H-204', 'Registration certificate (fictional placeholder)', 2),
    v(5, 'lab', 'City Diagnostics', 'Lahore · FX-L-031', 'Lab registration (fictional placeholder)', 1), v(6, 'lab', 'West End Lab', 'Karachi · FX-L-044', 'Lab registration (fictional placeholder)', 4),
    v(7, 'clinic', 'Park Avenue Clinic', 'Dr. Samira Khan · Lahore', 'Premises and licence (fictional placeholder)', 1), v(8, 'clinic', 'Northside Clinic', 'Dr. Noor Aziz · Lahore', 'Premises and licence (fictional placeholder)', 2),
    v(9, 'clinic', 'Garden Town Clinic', 'Dr. Noor Aziz · Lahore', 'Premises and licence (fictional placeholder)', 3),
  ];
  const emerg: EmergencyRow[] = [
    { id: fixtures.emergencyEvents[0]!.id, doctorName: 'Dr. Samira Khan', hospitalName: 'City General', maskedPatient: maskCarelinkId('CL-DEMO-0042'), openedAt: iso(-3 * H), expiresAt: iso(-1 * H), sessionStatus: 'closed', review: 'awaiting_review' },
    { id: fixtures.emergencyEvents[1]!.id, doctorName: fixtures.samira.name, hospitalName: fixtures.central.name, maskedPatient: maskCarelinkId(fixtures.amina.carelinkId), openedAt: iso(-30 * H), expiresAt: iso(-28 * H), sessionStatus: 'closed', review: 'reviewed_ok', reviewNote: 'Reason matches the case. No concerns.' },
  ];
  const flags: FlagRow[] = [
    { id: fixtures.flagIds[0]!, kind: 'emergency_no_outcome_note', detail: 'Emergency session closed more than 24 hours ago without an outcome note.', at: iso(-6 * H), status: 'open' },
    { id: fixtures.flagIds[1]!, kind: 'many_patients_opened', detail: 'One doctor opened 10 or more distinct patients within one hour.', at: iso(-20 * H), status: 'investigating' },
  ];
  const tpl: [string, string, string][] = [
    ['auth.login', 'doctor', 'Session start'], ['affiliation.approved', 'hospital_admin', 'Doctor affiliation'], ['verification.doctor_approved', 'main_admin', 'Doctor licence'],
    ['access.session_opened', 'doctor', 'CL-••••-0042'], ['access.session_ended', 'doctor', 'CL-••••-0042'], ['record.created', 'doctor', 'Record for CL-••••-0042'], ['appointment.booked', 'patient', 'Slot at City General'], ['file.url_issued', 'doctor', 'Report file for CL-••••-0042'],
  ];
  const raws: Raw[] = Array.from({ length: 40 }, (_, i) => {
    const [action, role, target] = tpl[i % tpl.length]!;
    return { seq: i + 1, at: iso(-(40 - i) * 0.5 * H), actorRole: role, actorLabel: role === 'main_admin' ? 'CareLink Admin' : role === 'hospital_admin' ? 'City General Admin' : 'Demo user', action, target, result: 'ok' as const };
  });
  return { docs, affs, slots, verifs, emerg, flags, audit: await buildChain(raws), demo: await makeDemoChain() };
}

let S: State;
let ready = makeState().then((s) => { S = s; });
export async function resetD(): Promise<void> { clinicOwners.clear(); ready = makeState().then((s) => { S = s; }); await ready; }
const listeners = new Set<(e: EmergencyRow) => void>();

const needHospital = (a: DActor): string => { if (a.role !== 'hospital_admin' || !a.hospitalId || !fixtures.accounts.some(x=>x.role===a.role && x.userId===a.userId && x.ctxId===a.hospitalId && x.status==='active')) throw new ApiError('FORBIDDEN', 'Hospital admin access only.'); return a.hospitalId; };
const needMain = (a: DActor) => { if (a.role !== 'main_admin' || a.userId !== D_IDS.mainAdmin) throw new ApiError('FORBIDDEN', 'CareLink admin access only.'); };
async function audit(a: DActor, action: string, target: string, result: 'ok' | 'denied' = 'ok') {
  const prev = S.audit.length ? S.audit[S.audit.length - 1] : undefined;
  S.audit.push(await link(prev?.rowHash ?? GENESIS, { seq: (prev?.seq ?? 0) + 1, at: new Date().toISOString(), actorRole: a.role, actorLabel: a.role === 'main_admin' ? 'CareLink Admin' : `${hospName(a.hospitalId ?? '')} Admin`, action, target, result }));
}
const own = (a: DActor) => { const h = needHospital(a); return h; };
const findAff = (a: DActor, id: string) => { const h = own(a); const r = S.affs.find((x) => x.id === id); if (!r) throw new ApiError('NOT_FOUND'); if (r.hospitalId !== h) throw new ApiError('FORBIDDEN', 'That request belongs to another hospital.'); return r; };
const clone = <T,>(x: T): T => structuredClone(x);

export const dMock: DApi = {
  async getHospitalStats(a) {
    await ready; const h = own(a); const aff = S.affs.filter((x) => x.hospitalId === h); const date = new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Karachi"}); const today = date.format(new Date());
    return { affiliatedDoctors: aff.filter((x) => x.status === 'approved' || x.status === 'suspended').length, activeDoctors: aff.filter((x) => x.status === 'approved').length, pendingAffiliations: aff.filter((x) => x.status === 'pending' || x.status === 'info_requested').length,
      todaysAppointments: S.slots.filter((s) => s.hospitalId === h && s.status === 'booked' && date.format(new Date(s.startsAt)) === today).length, openSlots: S.slots.filter((s) => s.hospitalId === h && s.status === 'open').length, pendingLookups: 0 };
  },
  async listAffiliations(a) { await ready; const h = own(a); return clone(S.affs.filter((x) => x.hospitalId === h)); },
  async reviewAffiliation(a, id, decision, note) {
    await ready; const r = findAff(a, id);
    if (r.initiatedBy === 'hospital' && r.status === 'pending') throw new ApiError('INVALID_TRANSITION');
    if (NOTE_REQUIRED.includes(decision) && (!note || note.trim().length < 3)) throw new ApiError('VALIDATION_FAILED', 'A short note is required for this decision.');
    r.status = nextStatus(r.status, decision); r.reviewNote = note?.trim() || undefined;
    await audit(a, `affiliation.${{ approve: 'approved', reject: 'rejected', request_info: 'info_requested', suspend: 'suspended', end: 'ended', reinstate: 'reinstated' }[decision]}`, `${r.doctorName} at ${hospName(r.hospitalId)}`);
    return clone(r);
  },
  async inviteDoctor(a, email) {
    await ready; const h = own(a); const d = S.docs.find((x) => x.email === email.trim().toLowerCase());
    if (!d) throw new ApiError('VALIDATION_FAILED', 'No registered doctor uses that email.');
    if (S.affs.some((x) => x.doctorId === d.id && x.hospitalId === h && isActiveRequest(x.status))) throw new ApiError('DUPLICATE_ACTIVE_REQUEST', 'This doctor already has an active request here.');
    const r: AffiliationRow = { id: fx(0x300 + S.affs.length + 1), hospitalId: h, doctorId: d.id, doctorName: d.name, specialisation: d.specialisation, registrationNo: d.reg, requestedAt: new Date().toISOString(), initiatedBy: 'hospital', licenceStatus: d.licence, status: 'pending', submittedInfo: 'Invited by the hospital.' };
    S.affs.push(r); await audit(a, 'affiliation.invited', `${d.name} at ${hospName(h)}`); return clone(r);
  },
  async listSlots(a) { await ready; const h = own(a); return clone(S.slots.filter((s) => s.hospitalId === h).sort((x, y) => x.startsAt.localeCompare(y.startsAt))); },
  async listHospitalDoctors(a) { await ready; const h = own(a); return S.affs.filter((x) => x.hospitalId === h && x.status === 'approved' && x.licenceStatus === 'approved').map((x) => ({ id: x.doctorId, name: x.doctorName })); },
  async createSlot(a, p) {
    await ready; const h = own(a); const d = S.affs.find((x) => x.hospitalId === h && x.doctorId === p.doctorId && x.status === 'approved' && x.licenceStatus === 'approved');
    if (!d) throw new ApiError('VALIDATION_FAILED', 'An approved affiliation and licence are required.');
    const s = new Date(p.startsAt).getTime(), e = new Date(p.endsAt).getTime();
    if (!(s > Date.now())) throw new ApiError('VALIDATION_FAILED', 'Choose a future start time.');
    if (!(e > s)) throw new ApiError('VALIDATION_FAILED', 'End time must be after start time.');
    if (S.slots.some((x) => x.doctorId === p.doctorId && s < new Date(x.endsAt).getTime() && e > new Date(x.startsAt).getTime())) throw new ApiError('VALIDATION_FAILED', 'This overlaps another slot for the same doctor.');
    const row: SlotRow = { id: crypto.randomUUID(), hospitalId: h, doctorId: p.doctorId, doctorName: d.doctorName, startsAt: new Date(s).toISOString(), endsAt: new Date(e).toISOString(), status: 'open' };
    S.slots.push(row); await audit(a, 'slot.created', `${d.doctorName} · ${row.startsAt}`); return clone(row);
  },
  async deleteSlot(a, id) {
    await ready; const h = own(a); const i = S.slots.findIndex((x) => x.id === id && x.hospitalId === h); if (i < 0) throw new ApiError('NOT_FOUND');
    if (S.slots[i]!.status === 'booked') throw new ApiError('VALIDATION_FAILED', 'This slot is booked. Cancel the booking with a reason first.');
    S.slots.splice(i, 1); await audit(a, 'slot.deleted', id);
  },
  async cancelBookedSlot(a, id, reason) {
    await ready; const h = own(a); const s = S.slots.find((x) => x.id === id && x.hospitalId === h); if (!s) throw new ApiError('NOT_FOUND');
    if (reason.trim().length < 3) throw new ApiError('VALIDATION_FAILED', 'A reason is required.');
    s.status = 'open'; s.bookedBy = undefined; await audit(a, 'appointment.cancelled', `${s.doctorName} · ${s.startsAt}`); return clone(s);
  },
  async getPlatformStats(a) {
    await ready; needMain(a);
    return { patients: 5, doctors: S.docs.length, hospitals: HOSPITALS.length, clinics: 1 + S.verifs.filter(v=>v.kind==="clinic" && v.status==="approved").length, labs: 2, pendingVerifications: S.verifs.filter((v) => v.status === 'pending').length, activeEmergencies: S.emerg.filter((e) => e.sessionStatus === 'active').length, openFlags: S.flags.filter((f) => f.status !== 'closed').length };
  },
  async listVerifications(a, kind) { await ready; needMain(a); return clone(S.verifs.filter((v) => v.kind === kind)); },
  async reviewVerification(a, kind, id, d, note) {
    await ready; needMain(a); const v = S.verifs.find((x) => x.id === id && x.kind === kind); if (!v) throw new ApiError('NOT_FOUND');
    if (v.status !== 'pending') throw new ApiError('INVALID_TRANSITION', 'This item was already decided.');
    if (d !== 'approve' && (!note || note.trim().length < 3)) throw new ApiError('VALIDATION_FAILED', 'A short note is required.');
    if (kind === "clinic") { await reviewClinic(a,id,d,note ?? ""); return clone(v); }
    v.status = d === 'approve' ? 'approved' : d === 'reject' ? 'rejected' : 'info_requested'; v.note = note?.trim() || undefined;
    if (kind === 'doctor' && d === 'approve') for (const doc of S.docs.filter((x) => x.name === v.name)) { doc.licence = 'approved'; S.affs.filter((x) => x.doctorId === doc.id).forEach((x) => { x.licenceStatus = 'approved'; }); }
    await audit(a, `verification.${kind}_${v.status}`, v.name); return clone(v);
  },
  async listEmergencies(a) { await ready; needMain(a); return clone(S.emerg); },
  async reviewEmergencyEvent(a, id, outcome, note) {
    await ready; needMain(a); const e = S.emerg.find((x) => x.id === id); if (!e) throw new ApiError('NOT_FOUND');
    if (e.review !== 'awaiting_review') throw new ApiError('INVALID_TRANSITION');
    if (outcome === 'flagged' && note.trim().length < 10) throw new ApiError('VALIDATION_FAILED', 'Explain the flag in at least 10 characters.');
    e.review = outcome; e.reviewNote = note.trim() || undefined; await audit(a, 'emergency.reviewed', `${e.doctorName} · ${e.maskedPatient} · ${outcome}`); return clone(e);
  },
  subscribeEmergency(a, cb) { needMain(a); listeners.add(cb); return () => { listeners.delete(cb); }; },
  async listFlags(a) { await ready; needMain(a); return clone(S.flags); },
  async listAudit(a) { await ready; needMain(a); return clone(S.audit); },
  async verifyAuditChain(a) { await ready; needMain(a); return checkChain(S.audit); },
  async demoChain(a) { await ready; needMain(a); return { rows: clone(S.demo), result: await checkChain(S.demo) }; },
  async demoTamper(a) { await ready; needMain(a); S.demo[2] = { ...S.demo[2]!, target: 'Altered after the fact' }; },
  async demoReset(a) { await ready; needMain(a); S.demo = await makeDemoChain(); },
  async demoSimulateEmergency(a) {
    await ready; needMain(a);
    const e: EmergencyRow = { id: fx(0x610 + S.emerg.length), doctorName: 'Dr. Noor Aziz', hospitalName: 'City General', maskedPatient: 'CL-••••-' + Math.random().toString(36).slice(2, 6).toUpperCase(), openedAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 2 * H).toISOString(), sessionStatus: 'active', review: 'awaiting_review' };
    S.emerg.unshift(e); await audit(a, 'emergency.open', `${e.doctorName} · ${e.maskedPatient}`); listeners.forEach((f) => f(clone(e))); return clone(e);
  },
};

type RequestResult = import('../../contract/types').Request
type Fields = import('../../contract/types').Fields

export async function doctorRequest(userId:string, op:'submit'|'respond'|'accept'|'withdraw'|'apply'|'withdrawClinic',
  id:string, fields:Fields={}):Promise<RequestResult> {
  await ready
  const doctor = fixtures.doctors.find(d=>d.userId===userId)
  const doc = S.docs.find(d=>d.id===doctor?.id)
  if(!doc) throw new ApiError('FORBIDDEN')
  const actor:DActor={userId,role:'doctor'}
  if(op==='apply') {
    const name=typeof fields.name==='string'?fields.name.trim():''
    if(!name || name.length>150) throw new ApiError('VALIDATION_FAILED')
    if(S.verifs.some(v=>v.kind==='clinic' && clinicOwners.get(v.id)===doc.id &&
      isActiveRequest(v.status) && v.name.toLowerCase()===name.toLowerCase())) throw new ApiError('DUPLICATE_ACTIVE_REQUEST')
    const key=crypto.randomUUID()
    clinicOwners.set(key,doc.id)
    S.verifs.push({id:key,kind:'clinic',name,detail:doc.name,evidence:'Fictional application',submittedAt:iso(0),status:'pending'})
    await audit(actor,'clinic.apply','Clinic application')
    return {id:key,status:'pending'}
  }
  if(op==='withdrawClinic') {
    const row=S.verifs.find(v=>v.kind==='clinic' && v.id===id)
    if(!row || clinicOwners.get(id)!==doc.id) throw new ApiError('FORBIDDEN')
    if(row.status!=='pending' && row.status!=='info_requested') throw new ApiError('INVALID_TRANSITION')
    row.status='withdrawn'
    await audit(actor,'clinic.withdraw','Clinic application')
    return {id,status:'withdrawn'}
  }
  const department=typeof fields.department==='string'?fields.department.trim().slice(0,120):''
  if(op==='submit') {
    if(!HOSPITALS.some(h=>h.id===id)) throw new ApiError('VALIDATION_FAILED')
    if(S.affs.some(a=>a.doctorId===doc.id && a.hospitalId===id && isActiveRequest(a.status)))
      throw new ApiError('DUPLICATE_ACTIVE_REQUEST')
    const key=crypto.randomUUID()
    S.affs.push({id:key,doctorId:doc.id,doctorName:doc.name,hospitalId:id,registrationNo:doc.reg,
      specialisation:doc.specialisation,requestedAt:iso(0),initiatedBy:'doctor',licenceStatus:doc.licence,
      status:'pending',submittedInfo:department})
    await audit(actor,'affiliation.submit',hospName(id))
    return {id:key,status:'pending'}
  }
  const row=S.affs.find(a=>a.id===id && a.doctorId===doc.id)
  if(!row) throw new ApiError('FORBIDDEN')
  if(op==='accept' && row.initiatedBy==='hospital' && row.status==='pending') row.status='approved'
  else if(op==='respond' && row.status==='info_requested') {
    row.status='pending'
    if(department) row.submittedInfo=department
  } else if(op==='withdraw' && ['pending','info_requested'].includes(row.status)) row.status='withdrawn'
  else throw new ApiError('INVALID_TRANSITION')
  await audit(actor,'affiliation.'+op,hospName(row.hospitalId))
  return {id,status:row.status}
}

export async function reviewClinic(actor:DActor,id:string,decision:import('../../contract/enums').AffiliationDecision,note:string):Promise<RequestResult> {
  await ready
  needMain(actor)
  const row=S.verifs.find(v=>v.id===id && v.kind==='clinic')
  if(!row) throw new ApiError('FORBIDDEN')
  if(NOTE_REQUIRED.includes(decision) && !note.trim()) throw new ApiError('VALIDATION_FAILED')
  row.status=nextStatus(row.status,decision)
  row.note=note.trim()
  await audit(actor,'clinic.'+decision,'Clinic application')
  return {id,status:row.status}
}

export async function adminMetadata(actor:DActor) {
  await ready
  needMain(actor)
  return {
    events:S.emerg.map(e=>({id:e.id,patientMaskedId:e.maskedPatient,openedAt:e.openedAt,status:e.review,
      doctorUserId:fixtures.doctors.find(d=>d.name===e.doctorName)!.userId})),
    activity:S.audit.map(r=>({id:fixtures.auditIds[r.seq-1]??fx(0x900+r.seq),actorUserId:null,action:r.action,createdAt:r.at})).reverse(),
  }
}
