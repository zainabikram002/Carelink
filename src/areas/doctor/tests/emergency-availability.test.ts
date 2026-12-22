import { fixtureAt } from "../../booking/tests/fixture-at.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { validDeclaration,validPrivateStep,emergencySeconds,permittedEmergencyRecords,normalizeEmergencyView,validOutcomeNote } from "../emergency.ts";
import type { EmergencyOpenView } from "../emergency.ts";
import { createEmergencyPort } from "../backend/emergency-port.ts";
import { slotTimes,scopedSlots,slotStatus,overlapsSlot } from "../availability.ts";
import { createBookingMock } from "../../booking/mock.ts";
import { createMockBookingBackend } from "../../booking/backend/mock-adapter.ts";
import { actors,bookingSeed,ids } from "../../booking/tests/fixtures.ts";

const now=new Date("2026-12-19T04:00:00Z"),expected={sessionId:"session",patientRef:"reference",workplaceId:"workplace"};
const summary={bloodGroup:null,allergies:[],chronicConditions:[],currentMedications:[],implants:[],organDonor:null,emergencyContact:null,recentSharedDiagnoses:[]};
const view:EmergencyOpenView={...expected,maskedRef:"Masked",status:"active",expiresAt:"2026-12-19T05:00:00Z",level:"summary",summary,records:[
  {id:"shared",title:"Demo shared",date:"Sample date",visibility:"shared",category:"lab"},
  {id:"private-one",title:"Demo private",date:"Sample date",visibility:"private",category:"lab"},
  {id:"private-two",title:"Demo private 2",date:"Sample date",visibility:"private",category:"other"}
]};
test("emergency declaration requires resolved reference, confirmation, justification and acknowledgement",()=>{
  const c={patientRef:"sample",maskedRef:"masked"};
  assert.equal(validDeclaration(c,true,"other","Fictional demo declaration",true),true);
  assert.equal(validDeclaration(c,false,"other","Fictional demo declaration",true),false);
  assert.equal(validDeclaration(undefined,true,"other","Fictional demo declaration",true),false);
  assert.equal(validDeclaration(c,true,"other","Fictional demo declaration",false),false);
});
test("session expiry, wrong identity and excessive duration fail closed",()=>{
  assert.equal(emergencySeconds(view,expected,now.getTime()),3600);
  assert.equal(emergencySeconds(view,{...expected,patientRef:"wrong"},now.getTime()),0);
  assert.equal(emergencySeconds(view,expected,Date.parse(view.expiresAt)),0);
  assert.equal(emergencySeconds({...view,expiresAt:"2026-12-19T07:00:00Z"},expected,now.getTime()),0);
});
test("emergency summary, shared and private-category display enforce distinct levels",()=>{
  assert.deepEqual(permittedEmergencyRecords(view),[]);
  assert.deepEqual(permittedEmergencyRecords({...view,level:"shared"}).map(r=>r.id),["shared"]);
  assert.deepEqual(permittedEmergencyRecords({...view,level:"private",privateCategory:"lab"}).map(r=>r.id),["shared","private-one"]);
  const sanitized=normalizeEmergencyView(view);
  assert.equal(sanitized.status,"active");
  if(sanitized.status==="active")assert.deepEqual(sanitized.records,[]);
});
test("private expansion requires shared scope, explicit permitted category and justification",()=>{
  const reason="Fictional demonstration reason.";
  assert.equal(validPrivateStep(view,"lab",["lab"],reason),false);
  assert.equal(validPrivateStep({...view,level:"shared"},"other",["lab"],reason),false);
  assert.equal(validPrivateStep({...view,level:"shared"},"lab",["lab"],reason),true);
});
test("closure projection strips medical data and malformed scope fails",()=>{
  const closed=normalizeEmergencyView({...view,status:"closed",eventId:"event",noteStatus:"required",noteDueAt:"2026-12-20T04:00:00Z"});
  assert.equal("summary" in closed,false);
  assert.equal("records" in closed,false);
  assert.throws(()=>normalizeEmergencyView({...view,level:"unexpected"}));
  assert.equal(validOutcomeNote(" "),false);
});
test("emergency adapter calls A-only transport and delegates private reauthentication",async()=>{
  const calls:unknown[]=[];
  const candidate={maskedRef:"masked",patientRef:"reference"};
  const api=createEmergencyPort(async(name,args)=>{calls.push([name,args]);return {data:candidate,error:null};},async(name,body)=>{calls.push([name,body]);return {data:{sessionId:"session",patientRef:"resolved-patient"},error:null};},{
    async matchCareLinkId(_id,phone){calls.push(["identity",phone]);return candidate;},
    async load(){return view;},
    async recover(){return view;},
    async expandPrivate(id,category,reason){calls.push(["reauth",id,category,reason]);},
    async outcome(id,note){calls.push(["outcome",id,note]);}
  });
  assert.deepEqual(await api.matchCareLinkId(" CL-DEMO-0042 ","+923000000000"),candidate);
  assert.deepEqual(await api.resolveQr(" demo-token "),candidate);
  assert.deepEqual(await api.open({patientRef:"reference",category:"other",reason:"Fictional demo reason",acknowledged:true}),{sessionId:"session",patientRef:"resolved-patient"});
  await api.expandShared("session","Fictional shared justification");
  await api.expandPrivate("session","lab","Fictional private justification");
  await api.end("session");
  await api.outcome("event","Demo outcome");
  assert.deepEqual(calls,[
    ["identity","+923000000000"],
    ["resolve_health_card_token",{token:"demo-token"}],
    ["a-emergency-open",{patient_ref:"reference",category:"other",reason:"Fictional demo reason",acknowledged:true}],
    ["expand_emergency_access",{session_id:"session",level:"shared",reason:"Fictional shared justification"}],
    ["reauth","session","lab","Fictional private justification"],
    ["end_access_session",{session_id:"session"}],
    ["outcome","event","Demo outcome"]
  ]);
});
test("clinic local times convert to UTC and reject invalid dates or reversed intervals",()=>{
  assert.deepEqual(slotTimes({date:"2026-12-19",start:"10:00",end:"10:30"},now),{startsAt:"2026-12-19T05:00:00.000Z",endsAt:"2026-12-19T05:30:00.000Z"});
  assert.equal(slotTimes({date:"2026-12-19",start:"11:00",end:"10:00"},now),null);
  assert.equal(slotTimes({date:"2026-02-30",start:"10:00",end:"10:30"},now),null);
  assert.equal(slotTimes({date:"2026-12-19",start:"08:00",end:"08:30"},now),null);
});
test("slot overlap and scope cannot be confused across workplaces",()=>{
  const seed=bookingSeed(now),s=fixtureAt(seed.slots,0);
  assert.equal(overlapsSlot({...s,id:"other"},seed.slots),true);
  assert.equal(overlapsSlot(s,seed.slots),false);
  assert.deepEqual(scopedSlots([s,{...s,id:"wrong",locationId:ids.central}],ids.samira,ids.cityGeneral,now),[s]);
});
test("doctor clinic slot becomes bookable by patient and retains cancelled history",async()=>{
  const seed=bookingSeed(now),mock=createBookingMock(seed,()=>now);
  const doctor=createMockBookingBackend(mock,actors.clinicDoctor),patient=createMockBookingBackend(mock,actors.patient);
  const s={...fixtureAt(seed.slots,0),id:"clinic-slot",doctorId:ids.otherDoctor,locationId:ids.westEnd};
  await doctor.upsertAvailability(s);
  assert.deepEqual(await patient.listSlots(ids.otherDoctor,ids.westEnd),[s]);
  assert.equal(slotStatus(s.id,await doctor.listAppointments()),"available");
  const a=await patient.bookAppointment(s.id,ids.amina,"Consultation","Demo visit");
  assert.equal(slotStatus(s.id,await doctor.listAppointments()),"booked");
  await patient.cancelAppointment(a.id,"Demo reason");
  assert.equal(slotStatus(s.id,await doctor.listAppointments()),"history");
});

import { confirmEmergencyView, loadAuthorizedEmergencyDetail } from "../emergency.ts";
test("emergency view revalidation never lengthens its original expiry",()=>{
  const scope={sessionId:view.sessionId,patientRef:view.patientRef,workplaceId:view.workplaceId};
  const later={...view,expiresAt:new Date(now.getTime()+90*60000).toISOString()};
  const original=Date.parse(view.expiresAt);
  const result=confirmEmergencyView(later,scope,now.getTime(),original);
  assert.equal(result.status==="active"&&Date.parse(result.expiresAt),Date.parse(view.expiresAt));
  assert.throws(()=>confirmEmergencyView(later,scope,original,original),/Access unavailable/);
  assert.throws(()=>confirmEmergencyView({...view,workplaceId:"other"},scope,now.getTime()),/Access unavailable/);
});
test("emergency detail rechecks the current authorized record after the read",async()=>{
  const shared={...view,level:"shared" as const};
  const r=permittedEmergencyRecords(shared)[0]!;
  const raw={sessionId:shared.sessionId,patientRef:shared.patientRef,workplaceId:shared.workplaceId,record:r,facts:["Fictional fact"]};
  let reads=0;
  const result=await loadAuthorizedEmergencyDetail(shared,r.id,async()=>{reads++;return shared;},async()=>raw,()=>now.getTime());
  assert.equal(reads,2);assert.deepEqual(result.detail.facts,["Fictional fact"]);
  for(const revoked of [{...shared,records:[]},{...shared,level:"summary"},{...shared,patientRef:"other"}]){
    reads=0;
    await assert.rejects(loadAuthorizedEmergencyDetail(shared,r.id,async()=>++reads===1?shared:revoked,async()=>raw,()=>now.getTime()),/Access unavailable/);
  }
  let detailCalls=0;
  await assert.rejects(loadAuthorizedEmergencyDetail(shared,"unrelated",async()=>shared,async()=>{detailCalls++;return raw;},()=>now.getTime()),/Access unavailable/);
  assert.equal(detailCalls,0);
});
