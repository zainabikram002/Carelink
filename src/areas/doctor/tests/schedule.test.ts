import { fixtureAt } from "../../booking/tests/fixture-at.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { splitSchedule, cancelDoctorVisit } from "../schedule.ts";
import type { DoctorDay, VisitSummary } from "../schedule.ts";
function visit(hour: number, status: VisitSummary["status"] = "booked"): VisitSummary {
  return { id:String(hour), startsAt:new Date(Date.UTC(2026,11,19,hour)).toISOString(),
    patientLabel:"Sample",visitType:"Review",status,checkedIn:true,canRecordOutcome:false };
}
function day(visits: VisitSummary[]): DoctorDay {
  return {contextId:"test",workplace:"Sample",greeting:"Hello",now:"2026-12-19T10:00:00Z",availableSlotsToday:0,visits};
}
test("today and upcoming split at midnight in Karachi",()=>{
  const data=day([visit(20),visit(18),visit(19),visit(7)]);
  const result=splitSchedule(data);
  assert.deepEqual(result.today.map(v=>v.id),["7","18"]);
  assert.deepEqual(result.upcoming.map(v=>v.id),["19","20"]);
  assert.equal(fixtureAt(data.visits,0).id,"20");
});
test("cancelled visits are hidden and finished visits do not count as waiting",()=>{
  const result=splitSchedule(day([visit(9,"completed"),visit(10,"no_show"),visit(11,"cancelled"),visit(12),visit(23,"cancelled")]));
  assert.equal(result.today.length,3);
  assert.equal(result.booked,1);
  assert.equal(result.checkedIn,1);
  assert.equal(result.upcoming.length,0);
  assert.deepEqual(result.history.map(v=>v.id),["23","11","10","9"]);
});
test("empty schedule has no invented appointments",()=>{
  assert.deepEqual(splitSchedule(day([])),{today:[],upcoming:[],overdue:[],history:[],booked:0,checkedIn:0});
});


test("doctor cancellation uses the existing booking port and notifies the scoped patient through its event",async()=>{
  const {createBookingMock}=await import("../../booking/mock.ts");
  const {createMockBookingBackend}=await import("../../booking/backend/mock-adapter.ts");
  const {actors,bookingSeed,ids}=await import("../../booking/tests/fixtures.ts");
  const now=new Date("2026-12-19T04:00:00Z"),seed=bookingSeed(now),mock=createBookingMock(seed,()=>now);
  const row=mock.api.bookAppointment(actors.patient,fixtureAt(seed.slots,0).id,ids.amina,"Consultation","Demo");
  const own=createMockBookingBackend(mock,actors.doctor);
  const other=createMockBookingBackend(mock,actors.clinicDoctor);
  await assert.rejects(()=>cancelDoctorVisit(other,row.id,"Wrong workplace"),/Appointment unavailable/);
  await assert.rejects(()=>cancelDoctorVisit(own,row.id,"   "),/reason/);
  assert.equal(mock.snapshot().events.length,1);
  await cancelDoctorVisit(own,row.id,"  Doctor unavailable  ");
  const patient=mock.api.listAppointments(actors.patient).find(a=>a.id===row.id);
  assert.equal(patient?.status,"cancelled");
  assert.equal(patient?.cancellationReason,"Doctor unavailable");
  const event=mock.snapshot().events.at(-1);
  assert.equal(event?.action,"appointment.cancelled");
  assert.equal(event?.appointment.patientId,ids.amina);
  assert.equal(event?.actor.role,"doctor");
  assert.deepEqual(mock.snapshot().pendingSessionClosures,[row.id]);
  await assert.rejects(()=>cancelDoctorVisit(own,row.id,"Second cancel"),/not active/);
  assert.equal(mock.snapshot().events.length,2);
});
test("doctor cancellation fails closed on invalid reason or unconfirmed result",async()=>{
  let called=0;
  const api={cancelAppointment:async(id:string)=>{called++;return {id,slotId:"s",patientId:"p",doctorId:"d",locationId:"l",visitType:"Demo",purpose:"Demo",status:"booked" as const};}};
  await assert.rejects(()=>cancelDoctorVisit(api,"id","x".repeat(1001)),/reason/);
  assert.equal(called,0);
  await assert.rejects(()=>cancelDoctorVisit(api,"id","Demo"),/not confirmed/);
  assert.equal(called,1);
});

test("terminal appointment history is sorted and never counts as a new booking",()=>{
  const invalid={...visit(2,"cancelled"), startsAt:"invalid"};
  const result=splitSchedule(day([visit(23,"cancelled"),visit(1,"completed"),visit(20),invalid]));
  assert.deepEqual(result.history.map(v=>v.id),["23","1"]);
  assert.deepEqual(result.upcoming.map(v=>v.id),["20"]);
  assert.equal(result.booked,0);
});


test("past unresolved appointments remain visible separately from terminal history",()=>{
  const old={...visit(10),id:"old",startsAt:"2026-12-18T00:00:00Z"};
  const recent={...visit(11),id:"recent",startsAt:"2026-12-18T18:59:00Z"};
  const oldClosed={...old,id:"closed",status:"no_show" as const};
  const result=splitSchedule(day([old,oldClosed,recent,visit(8),visit(20)]));
  assert.deepEqual(result.overdue.map(v=>v.id),["recent","old"]);
  assert.deepEqual(result.history.map(v=>v.id),["closed"]);
  assert.deepEqual(result.today.map(v=>v.id),["8"]);
  assert.deepEqual(result.upcoming.map(v=>v.id),["20"]);
  assert.equal(result.booked,1);
});
