import { describe, it, expect, beforeEach } from 'vitest'
import { ApiError, type DActor } from '../data/d-types';
import { D_ACTORS, dMock as api, resetD } from '../data/mock/dashboards';

const code = async (p: Promise<unknown>) => { try { await p; return 'NO_ERROR'; } catch (e) { return (e as ApiError).code; } };
beforeEach(async () => { await resetD(); });

describe('hospital isolation (PRD 7.2 tests 4, 5)', () => {
  it('lists only the admin’s own hospital requests', async () => {
    const h1 = await api.listAffiliations(D_ACTORS.hospital1), h2 = await api.listAffiliations(D_ACTORS.hospital2);
    expect(h1.length).toBeGreaterThan(0); expect(h2.length).toBeGreaterThan(0);
    expect(h1.every((r) => r.hospitalId === D_ACTORS.hospital1.hospitalId)).toBe(true);
    expect(h1.some((r) => h2.some((x) => x.id === r.id))).toBe(false);
  });
  it('hospital 1 admin cannot read or decide a hospital 2 request', async () => {
    const other = (await api.listAffiliations(D_ACTORS.hospital2)).find((r) => r.status === 'pending')!;
    expect(await code(api.reviewAffiliation(D_ACTORS.hospital1, other.id, 'approve'))).toBe('FORBIDDEN');
    expect((await api.listAffiliations(D_ACTORS.hospital2)).find((r) => r.id === other.id)!.status).toBe('pending');
  });
  it('main admin and other roles cannot use hospital endpoints', async () => {
    expect(await code(api.listAffiliations(D_ACTORS.main))).toBe('FORBIDDEN');
    expect(await code(api.listSlots({ userId: 'x', role: 'doctor' } as DActor))).toBe('FORBIDDEN');
  });
  it('hospital admin cannot reach platform endpoints (no clinic approvals, no audit)', async () => {
    expect(await code(api.listVerifications(D_ACTORS.hospital1, 'clinic'))).toBe('FORBIDDEN');
    expect(await code(api.listAudit(D_ACTORS.hospital1))).toBe('FORBIDDEN');
    expect(await code(api.listEmergencies(D_ACTORS.hospital1))).toBe('FORBIDDEN');
  });
});

describe('affiliation decisions', () => {
  it('approves a pending request and writes an audit row', async () => {
    const before = (await api.listAudit(D_ACTORS.main)).length;
    const r = (await api.listAffiliations(D_ACTORS.hospital1)).find((x) => x.status === 'pending')!;
    expect((await api.reviewAffiliation(D_ACTORS.hospital1, r.id, 'approve')).status).toBe('approved');
    const audit = await api.listAudit(D_ACTORS.main);
    expect(audit.length).toBe(before + 1); expect(audit.at(-1)!.action).toBe('affiliation.approved');
  });
  it('requires a note for reject and rejects invalid transitions', async () => {
    const r = (await api.listAffiliations(D_ACTORS.hospital1)).find((x) => x.status === 'pending')!;
    expect(await code(api.reviewAffiliation(D_ACTORS.hospital1, r.id, 'reject'))).toBe('VALIDATION_FAILED');
    await api.reviewAffiliation(D_ACTORS.hospital1, r.id, 'reject', 'Not a match for this department');
    expect(await code(api.reviewAffiliation(D_ACTORS.hospital1, r.id, 'approve'))).toBe('INVALID_TRANSITION');
  });
  it('blocks a second active request for the same doctor and hospital', async () => {
    expect(await code(api.inviteDoctor(D_ACTORS.hospital1, 'samira@carelink.invalid'))).toBe('DUPLICATE_ACTIVE_REQUEST');
    expect(await code(api.inviteDoctor(D_ACTORS.hospital1, 'nobody@demo.example'))).toBe('VALIDATION_FAILED');
  });
  it('keeps a pending-licence doctor visibly unverified', async () => {
    const r = (await api.listAffiliations(D_ACTORS.hospital1)).find((x) => x.doctorName.includes('Adeel'))!;
    expect(r.licenceStatus).toBe('pending');
  });
});

describe('verification (main admin)', () => {
  it('approving a doctor licence updates the licence status shown to hospitals', async () => {
    const v = (await api.listVerifications(D_ACTORS.main, 'doctor')).find((x) => x.name.includes('Adeel'))!;
    await api.reviewVerification(D_ACTORS.main, 'doctor', v.id, 'approve');
    expect((await api.listAffiliations(D_ACTORS.hospital1)).find((x) => x.doctorName.includes('Adeel'))!.licenceStatus).toBe('approved');
  });
  it('a decided item cannot be decided again', async () => {
    const v = (await api.listVerifications(D_ACTORS.main, 'lab'))[0]!;
    await api.reviewVerification(D_ACTORS.main, 'lab', v.id, 'approve');
    expect(await code(api.reviewVerification(D_ACTORS.main, 'lab', v.id, 'reject', 'changed my mind'))).toBe('INVALID_TRANSITION');
  });
});

describe('slots', () => {
  const t = (h: number) => { const d = new Date(); d.setDate(d.getDate() + 9); d.setHours(h, 0, 0, 0); return d.toISOString(); };
  it('blocks overlapping slots for one doctor and allows adjacent ones', async () => {
    const doc = (await api.listHospitalDoctors(D_ACTORS.hospital1))[0]!;
    await api.createSlot(D_ACTORS.hospital1, { doctorId: doc.id, startsAt: t(9), endsAt: t(10) });
    expect(await code(api.createSlot(D_ACTORS.hospital1, { doctorId: doc.id, startsAt: t(9.5 as number), endsAt: t(11) }))).toBe('VALIDATION_FAILED');
    expect(await code(api.createSlot(D_ACTORS.hospital1, { doctorId: doc.id, startsAt: t(10), endsAt: t(11) }))).toBe('NO_ERROR');
  });
  it('a booked slot cannot be deleted until the booking is cancelled with a reason', async () => {
    const booked = (await api.listSlots(D_ACTORS.hospital1)).find((s) => s.status === 'booked')!;
    expect(booked.bookedBy).toBe('A•••• Y••••');
    expect(await code(api.deleteSlot(D_ACTORS.hospital1, booked.id))).toBe('VALIDATION_FAILED');
    expect(await code(api.cancelBookedSlot(D_ACTORS.hospital1, booked.id, ''))).toBe('VALIDATION_FAILED');
    await api.cancelBookedSlot(D_ACTORS.hospital1, booked.id, 'Doctor unavailable');
    expect(await code(api.deleteSlot(D_ACTORS.hospital1, booked.id))).toBe('NO_ERROR');
  });
});

describe('audit chain (PRD 7.2 test 24)', () => {
  it('the seeded chain of 40 rows is intact', async () => {
    const rows = await api.listAudit(D_ACTORS.main); expect(rows.length).toBe(40);
    expect(await api.verifyAuditChain(D_ACTORS.main)).toEqual({ intact: true, checked: 40 });
  });
  it('stays intact as new actions append to it', async () => {
    const r = (await api.listAffiliations(D_ACTORS.hospital1)).find((x) => x.status === 'pending')!;
    await api.reviewAffiliation(D_ACTORS.hospital1, r.id, 'approve');
    expect(await api.verifyAuditChain(D_ACTORS.main)).toMatchObject({ intact: true, checked: 41 });
  });
  it('demo tamper breaks only the separate demo chain, and reset repairs it', async () => {
    expect((await api.demoChain(D_ACTORS.main)).result.intact).toBe(true);
    await api.demoTamper(D_ACTORS.main);
    const broken = (await api.demoChain(D_ACTORS.main)).result;
    expect(broken).toMatchObject({ intact: false, brokenAtSeq: 3 });
    expect((await api.verifyAuditChain(D_ACTORS.main)).intact).toBe(true);
    await api.demoReset(D_ACTORS.main);
    expect((await api.demoChain(D_ACTORS.main)).result.intact).toBe(true);
  });
  it('only the main admin can run the demo tools', async () => {
    expect(await code(api.demoTamper(D_ACTORS.hospital1))).toBe('FORBIDDEN');
  });
});

describe('emergency monitoring', () => {
  it('pushes a live event to subscribers and logs it', async () => {
    const got: string[] = []; const off = api.subscribeEmergency(D_ACTORS.main, (e) => got.push(e.id));
    const e = await api.demoSimulateEmergency(D_ACTORS.main); off();
    expect(got).toEqual([e.id]); expect((await api.listAudit(D_ACTORS.main)).at(-1)!.action).toBe('emergency.open');
  });
  it('a flag needs an explanation and a review is recorded', async () => {
    const e = (await api.listEmergencies(D_ACTORS.main)).find((x) => x.review === 'awaiting_review')!;
    expect(await code(api.reviewEmergencyEvent(D_ACTORS.main, e.id, 'flagged', 'short'))).toBe('VALIDATION_FAILED');
    expect((await api.reviewEmergencyEvent(D_ACTORS.main, e.id, 'reviewed_ok', 'Matches the case.')).review).toBe('reviewed_ok');
  });
});

describe('admin payloads hold metadata only (PRD 7.2 tests 14, 15)', () => {
  it('no clinical keys or masked-ID leaks anywhere in what admin screens receive', async () => {
    const dump = JSON.stringify([
      await api.listAffiliations(D_ACTORS.hospital1), await api.listSlots(D_ACTORS.hospital1), await api.getHospitalStats(D_ACTORS.hospital1),
      await api.listVerifications(D_ACTORS.main, 'doctor'), await api.listEmergencies(D_ACTORS.main), await api.listAudit(D_ACTORS.main), await api.listFlags(D_ACTORS.main),
    ]);
    for (const k of ['diagnosis', 'prescription', 'medication', 'reportText', 'fileUrl', 'CL-DEMO-0042', 'Amina Yusuf']) expect(dump, k).not.toContain(k);
    expect(dump).toContain('CL-••••-0042');
  });
});

it('cannot approve an invitation on behalf of a doctor',async()=>{
  const invitation=await api.inviteDoctor(D_ACTORS.hospital1,'doctor6@carelink.invalid')
  await expect(api.reviewAffiliation(D_ACTORS.hospital1,invitation.id,'approve')).rejects.toMatchObject({code:'INVALID_TRANSITION'})
})
