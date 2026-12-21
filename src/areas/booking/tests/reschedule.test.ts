import test from "node:test";
import assert from "node:assert/strict";
import { createBookingMock } from "../mock.ts";
import { createMockBookingBackend } from "../backend/mock-adapter.ts";
import { createBookingBackend } from "../backend/rpc.ts";
import { actors, bookingSeed, ids } from "./fixtures.ts";

const now=new Date("2030-05-07T08:00:00Z");
function setup(){
  const seed=bookingSeed(now);
  seed.slots.push({...seed.slots[0]!,id:"other-location",locationId:ids.central});
  let clock=now,seq=0;
  const store=createBookingMock(seed,()=>clock,()=>String(++seq));
  const source=seed.slots[0]!,target=seed.slots[1]!,third=seed.slots[2]!;
  const old=store.api.bookAppointment(actors.patient,source.id,ids.amina,"Review","Fictional purpose");
  return {store,old,source,target,third,setClock:(v:Date)=>clock=v};
}
test("reschedule keeps history, moves access events and frees only the original time",async()=>{
  const {store,old,source,target}=setup();
  const p=createMockBookingBackend(store,actors.patient);
  const next=await p.rescheduleAppointment(old.id,target.id);
  assert.notEqual(next.id,old.id);
  assert.equal(next.status,"booked");
  assert.equal(next.purpose,old.purpose);
  assert.equal(next.slotId,target.id);
  const rows=await p.listAppointments();
  assert.equal(rows.find(r=>r.id===old.id)?.cancellationReason,"Rescheduled");
  assert.equal(rows.find(r=>r.id===old.id)?.startsAt,source.startsAt);
  assert.equal(rows.filter(r=>r.status==="booked").length,1);
  assert.deepEqual(store.snapshot().events.slice(-2).map(e=>e.action),["appointment.cancelled","appointment.booked"]);
  assert.deepEqual(store.snapshot().pendingSessionClosures,[old.id]);
  const open=await p.listSlots(old.doctorId,old.locationId);
  assert(open.some(s=>s.id===source.id));assert(!open.some(s=>s.id===target.id));
});
test("occupied target, wrong patient, different workplace and same slot preserve original",()=>{
  const {store,old,target,source}=setup();
  store.api.bookAppointment(actors.anotherPatient,target.id,ids.otherPatient,"Review","Fictional");
  const before=store.snapshot();
  for(const [actor,slot] of [[actors.patient,target.id],[actors.anotherPatient,source.id],[actors.patient,"other-location"],[actors.patient,source.id]] as const)
    assert.throws(()=>store.api.rescheduleAppointment(actor,old.id,slot));
  assert.deepEqual(store.snapshot(),before);
});
test("patient cutoff and staff scope enforced; hospital result masks patient information",()=>{
  const {store,old,source,target,setClock}=setup();
  setClock(new Date(Date.parse(source.startsAt)-3600000));
  assert.throws(()=>store.api.rescheduleAppointment(actors.patient,old.id,target.id),{code:"VALIDATION_FAILED"});
  assert.throws(()=>store.api.rescheduleAppointment(actors.otherHospital,old.id,target.id),{code:"FORBIDDEN"});
  const moved=store.api.rescheduleAppointment(actors.hospital,old.id,target.id);
  assert.equal(moved.patientId,"Masked");assert.equal(moved.purpose,"");
  assert.throws(()=>store.api.rescheduleAppointment(actors.hospital,old.id,source.id),{code:"INVALID_TRANSITION"});
});
test("rescheduling at three future bookings stays within cap",()=>{
  const {store,old,target,third}=setup();
  const open=store.api.listSlots(actors.patient,old.doctorId,old.locationId);
  store.api.bookAppointment(actors.patient,third.id,ids.amina,"Review","Fictional");
  store.api.bookAppointment(actors.patient,open[2]!.id,ids.amina,"Review","Fictional");
  store.api.rescheduleAppointment(actors.patient,old.id,target.id);
  assert.equal(store.api.listAppointments(actors.patient).filter(a=>a.status==="booked").length,3);
});
test("real RPC uses exact contract and rejects unconfirmed or duplicate result",async()=>{
  const {old,target}=setup();
  const calls:unknown[]=[];
  const api=createBookingBackend(async(name,args)=>{
    calls.push([name,args]);return {data:{...old,id:"replacement",slotId:target.id},error:null};
  });
  assert.equal((await api.rescheduleAppointment(old.id,target.id)).id,"replacement");
  assert.deepEqual(calls,[["reschedule_appointment",{id:old.id,new_slot_id:target.id}]]);
  const invalid=createBookingBackend(async()=>({data:{...old,slotId:target.id},error:null}));
  await assert.rejects(()=>invalid.rescheduleAppointment(old.id,target.id),/Unexpected booking response/);
});
