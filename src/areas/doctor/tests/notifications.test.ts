import test from "node:test";
import assert from "node:assert/strict";
import { createBookingMock } from "../../booking/mock.ts";
import { actors, bookingSeed, ids } from "../../booking/tests/fixtures.ts";
import type { Actor } from "../../booking/contracts.ts";
import { createBookingNotificationDemo, createDoctorNotificationPort, doctorBookingNotifications, unreadCount } from "../notifications.ts";
const now=new Date("2030-01-01T00:00:00Z");
function setup(){const seed=bookingSeed(now),store=createBookingMock(seed,()=>now);return {seed,store};}
test("successful booking, patient cancellation and rescheduling notify only the scoped doctor without clinical details",()=>{
  const {seed,store}=setup(),api=store.api,slot=seed.slots[0]!;
  const a=api.bookAppointment(actors.patient,slot.id,ids.amina,"Clinical secret","PRIVATE_PURPOSE");
  const b=api.rescheduleAppointment(actors.patient,a.id,seed.slots[1]!.id);
  // Free-text reason resembling a reschedule must still be a cancellation.
  api.cancelAppointment(actors.patient,b.id,"Rescheduled");
  const rows=doctorBookingNotifications(store.snapshot().events,actors.doctor);
  assert.deepEqual(rows.map(r=>r.title),["Appointment cancelled","Appointment rescheduled","New appointment"]);
  assert.equal(rows.find(r=>r.title==="Appointment rescheduled")?.entityId,b.id);
  assert.equal(unreadCount(rows),3);
  for(const secret of [ids.amina,"Clinical secret","PRIVATE_PURPOSE","Rescheduled\""])assert(!JSON.stringify(rows).includes(secret));
  assert.deepEqual(doctorBookingNotifications(store.snapshot().events,{...actors.doctor,locationId:ids.central}),[]);
  assert.deepEqual(doctorBookingNotifications(store.snapshot().events,{...actors.doctor,doctorId:ids.otherDoctor}),[]);
  assert.deepEqual(doctorBookingNotifications(store.snapshot().events,{...actors.doctor,approved:false}),[]);
});
test("own doctor cancellation and unsuccessful or repeated operations do not create doctor alerts",()=>{
  const {seed,store}=setup(),a=store.api.bookAppointment(actors.patient,seed.slots[0]!.id,ids.amina,"Review","Sample");
  assert.throws(()=>store.api.cancelAppointment(actors.anotherPatient,a.id,"Wrong"));
  store.api.cancelAppointment(actors.doctor,a.id,"Doctor unavailable");
  assert.throws(()=>store.api.cancelAppointment(actors.doctor,a.id,"Repeat"));
  const events=store.snapshot().events;
  assert.equal(doctorBookingNotifications([...events,...events],actors.doctor).length,1);
});
test("read state, mark all, wrong workplace and different role are scoped on every operation",async()=>{
  const {seed,store}=setup();let actor:Actor=actors.doctor;
  const port=createBookingNotificationDemo(()=>store.snapshot().events,async()=>actor,()=>now);
  const a=store.api.bookAppointment(actors.patient,seed.slots[0]!.id,ids.amina,"Review","Sample");
  const id=(await port.list())[0]!.id;
  await port.markNotificationRead(id);
  assert.equal(unreadCount(await port.list()),0);
  store.api.cancelAppointment(actors.patient,a.id,"Patient unavailable");
  assert.equal(unreadCount(await port.list()),1);
  actor={...actors.doctor,locationId:ids.central};
  await assert.rejects(()=>port.markNotificationRead(id),/FORBIDDEN/);
  await port.markAllNotificationsRead();assert.equal((await port.list()).length,0);
  actor=actors.doctor;assert.equal(unreadCount(await port.list()),1);
  await port.markAllNotificationsRead();assert.equal(unreadCount(await port.list()),0);
  actor=actors.patient;await assert.rejects(()=>port.list(),/FORBIDDEN/);
  await assert.rejects(()=>port.markAllNotificationsRead(),/FORBIDDEN/);
});
test("hospital cancellation notifies the booked doctor, not another workplace",()=>{
  const {seed,store}=setup(),a=store.api.bookAppointment(actors.patient,seed.slots[0]!.id,ids.amina,"Review","Sample");
  store.api.cancelAppointment(actors.hospital,a.id,"Fictional");
  const rows=doctorBookingNotifications(store.snapshot().events,actors.doctor);
  assert.equal(rows[0]?.title,"Appointment cancelled");
  assert.match(rows[0]!.body,/Your hospital/);
});
test("shared port preserves exact existing notification contract and rejects malformed data",async()=>{
  const calls:string[]=[];
  const port=createDoctorNotificationPort({list:async()=>[{id:"id",title:"Booking",body:"Metadata only",entityType:"appointment",entityId:"appt",createdAt:now.toISOString(),readAt:null}],markNotificationRead:async id=>{calls.push(id)},markAllNotificationsRead:async()=>{calls.push("all")}});
  assert.equal((await port.list())[0]?.id,"id");
  await port.markNotificationRead("id");await port.markAllNotificationsRead();assert.deepEqual(calls,["id","all"]);
  const bad=createDoctorNotificationPort({...port,list:async()=>[{id:"x"}] as never});
  await assert.rejects(()=>bad.list(),/unavailable/);
});
