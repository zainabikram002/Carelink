import { fixtureAt } from "./fixture-at.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { createBookingMock } from "../mock.ts";
import { createMockBookingBackend } from "../backend/mock-adapter.ts";
import { availableFor, appointmentGroups, canCancel, validBooking } from "../patient-booking.ts";
import { actors, bookingSeed, ids } from "./fixtures.ts";
const now=new Date("2026-12-19T04:00:00Z");
const setup=()=>{
  const seed=bookingSeed(now);
  const mock=createBookingMock(seed,()=>now);
  return {seed,mock,patient:createMockBookingBackend(mock,actors.patient),doctor:createMockBookingBackend(mock,actors.doctor),admin:createMockBookingBackend(mock,actors.hospital)};
};
test("patient booking and doctor's schedule use the same shared mock",async()=>{
  const {patient,doctor,seed}=setup();
  const found=await patient.searchProviders({query:"Samira"});
  assert.equal(found.length,2);
  const [slot]=await patient.listSlots(ids.samira,ids.cityGeneral);
  assert.ok(slot);
  const a=await patient.bookAppointment(slot.id,ids.amina,"Consultation","Demo follow-up");
  const [visit]=await doctor.listAppointments();
  assert.ok(visit);
  assert.equal(visit.id,a.id);
  assert.equal(visit.startsAt,fixtureAt(seed.slots,0).startsAt);
  assert.equal((await patient.listSlots(ids.samira,ids.cityGeneral)).length,6);
});
test("cancellation history is preserved after hospital removes released slot",async()=>{
  const {patient,admin,seed}=setup();
  const s=fixtureAt(seed.slots,0);
  const a=await patient.bookAppointment(s.id,ids.amina,"Consultation","Demo");
  await patient.cancelAppointment(a.id,"Demo reason");
  await assert.rejects(admin.manageHospitalSlots("edit",{...s,endsAt:new Date(Date.parse(s.endsAt)+60000).toISOString()}),{code:"INVALID_TRANSITION"});
  await admin.manageHospitalSlots("delete",s);
  await assert.rejects(admin.manageHospitalSlots("create",s),{code:"FORBIDDEN"});
  const [history]=appointmentGroups(ids.amina,await patient.listAppointments(),now).history;
  assert.ok(history);
  assert.equal(history.status,"cancelled");
  assert.equal(history.startsAt,s.startsAt);
  assert.equal((await patient.listSlots(ids.samira,ids.cityGeneral)).length,6);
});
test("available slots cannot leak across locations and expiry is checked",()=>{
  const {seed}=setup(),p=fixtureAt(seed.providers,0),s=fixtureAt(seed.slots,0);
  const past={...s,id:"past",startsAt:now.toISOString()};
  const wrong={...s,id:"wrong",locationId:ids.central};
  assert.deepEqual(availableFor(p,[past,wrong,s],now),[s]);
  assert.deepEqual(availableFor({...p,approved:false},[s],now),[]);
});
test("patient sees only own appointments, cancellation at exact cutoff",async()=>{
  const {patient,seed}=setup();
  await patient.bookAppointment(fixtureAt(seed.slots,0).id,ids.amina,"Consultation","Demo");
  const [row]=await patient.listAppointments();
  assert.ok(row);
  const cutoff=new Date(Date.parse(row.startsAt)-2*3600000);
  assert.equal(canCancel(row,cutoff),true);
  assert.equal(canCancel(row,new Date(cutoff.getTime()+1)),false);
  const groups=appointmentGroups(ids.amina,[row,{...row,id:"private",patientId:ids.otherPatient}],now);
  assert.equal(groups.upcoming.length,1);
  assert.equal(groups.history.length,0);
});
test("blank and oversized inputs cannot reach booking confirmation",()=>{
  assert.equal(validBooking("Consultation","   "),false);
  assert.equal(validBooking("Consultation","x".repeat(1001)),false);
  assert.equal(validBooking("","Sample"),false);
  assert.equal(validBooking("Follow-up","Sample"),true);
});
