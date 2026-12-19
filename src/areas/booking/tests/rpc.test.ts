import { fixtureAt } from "./fixture-at.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { createBookingBackend } from "../backend/rpc.ts";
const response = { id:"a",slotId:"s", patientId:"p", doctorId:"d", locationId:"l", visitType:"Consultation", purpose:"Follow-up", status:"booked" };
test("RPC adapter sends exact PRD booking arguments, no client actor", async () => {
  const api = createBookingBackend(async (name,args) => {
    assert.equal(name,"book_appointment");
    assert.deepEqual(args,{slot_id:"s",patient_id:"p",visit_type:"Consultation",purpose:"Follow-up"});
    return {data:response,error:null};
  });
  assert.deepEqual(await api.bookAppointment("s","p","Consultation","Follow-up"),response);
});
test("slot contention displays required message and never auto-retries", async () => {
  let calls=0;
  const api = createBookingBackend(async () => { calls++; return {data:null,error:{message:"SLOT_TAKEN"}}; });
  await assert.rejects(api.bookAppointment("s","p","Consultation","Follow-up"),{code:"SLOT_TAKEN",message:"That time was just booked. Pick another."});
  assert.equal(calls,1);
});
test("backend denial does not expose unexpected SQL errors", async () => {
  const api = createBookingBackend(async () => ({data:null,error:{message:"sensitive SQL details"}}));
  await assert.rejects(api.listAppointments(),{message:"Booking service unavailable. Refresh before trying again."});
});
test("malformed server response fails instead of displaying fabricated data", async () => {
  const api = createBookingBackend(async () => ({data:[{id:"a"}],error:null}));
  await assert.rejects(api.listAppointments(),{message:"Unexpected booking response. Refresh and try again."});
});
test("list and outcome use exact RPCs and timestamps normalize to UTC", async () => {
  const calls:string[]=[];
  const api = createBookingBackend(async (name,args) => {
    calls.push(name);
    if(name==="list_appointments") return {data:[{...response,startsAt:"2026-12-19T12:00:00+05:00",endsAt:"2026-12-19T12:30:00+05:00"}],error:null};
    assert.deepEqual(args,{id:"a",outcome:"completed"});
    return {data:{...response,status:"completed"},error:null};
  });
  assert.equal(fixtureAt((await api.listAppointments()),0).startsAt,"2026-12-19T07:00:00.000Z");
  assert.equal((await api.setAppointmentOutcome("a","completed")).status,"completed");
  assert.deepEqual(calls,["list_appointments","set_appointment_outcome"]);
});
