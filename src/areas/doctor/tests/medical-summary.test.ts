import test from "node:test";
import assert from "node:assert/strict";
import type {CareRoute,SharedRecord,RecordDetail,SummarySnapshot} from "../clinical.ts";
import {authorizedDetail} from "../clinical.ts";
import {buildMedicalSummary,summaryFingerprint} from "../medical-summary.ts";
const now=new Date("2030-01-01T10:00:00Z");
const route:CareRoute={id:"session-a",patientId:"patient-a",workplaceId:"hospital-a",label:"Fictional patient A",maskedRef:"CL-••01",visit:"Review",expiresAt:"2030-01-01T10:15:00Z",active:true};
const record=(id:string,extra:Partial<SharedRecord>={}):SharedRecord=>({id,patientId:route.patientId,sessionId:route.id,title:"Fictional record "+id,date:"2030-01-01",kind:"lab",source:"hospital_verified",visibility:"shared",status:"active",...extra});
const sample=record("a",{kind:"consultation"});
const lab=record("b",{source:"lab_submitted"});
const hidden=record("private",{visibility:"private"});
const other=record("another",{patientId:"patient-b"});
const stale=record("stale",{sessionId:"old-session"});
const waiting=record("waiting",{status:"pending"});
const details:RecordDetail[]=[
  {record:sample,facts:[{section:"history",text:"Exact fictional history for patient A"},{section:"allergies",text:"Explicit fictional allergy"}]},
  {record:lab,facts:[{section:"laboratory",text:"Exact fictional laboratory content"}]},
  {record:hidden,facts:[{section:"notes",text:"PRIVATE_SENTINEL"}]},
  {record:other,facts:[{section:"notes",text:"OTHER_PATIENT_SENTINEL"}]},
  {record:stale,facts:[{section:"notes",text:"STALE_SESSION_SENTINEL"}]},
  {record:waiting,facts:[{section:"notes",text:"PENDING_SENTINEL"}]},
];
const snapshot:SummarySnapshot={route,records:[sample,lab,hidden,other,stale,waiting],details};

test("patient summary includes exact shared facts, sources and date, excluding private, other-patient, pending and stale records",()=>{
  const before=structuredClone(snapshot);
  const s=buildMedicalSummary(snapshot,route,route.workplaceId,now),raw=JSON.stringify(s);
  assert.equal(s.patientName,route.label);assert.equal(s.generatedAt,now.toISOString());
  for(const t of ["Exact fictional history for patient A","Explicit fictional allergy","Exact fictional laboratory content","Hospital verified","Lab submitted"])assert.ok(raw.includes(t));
  for(const t of ["PRIVATE_SENTINEL","OTHER_PATIENT_SENTINEL","STALE_SESSION_SENTINEL","PENDING_SENTINEL"])assert.ok(!raw.includes(t));
  assert.deepEqual(snapshot,before);
});
test("missing information is distinct from medication status guesses",()=>{
  const rx=record("rx",{kind:"prescription",title:"Fictional unknown medication"});
  const s=buildMedicalSummary({route,records:[rx],details:[{record:rx,facts:[]}]},route,route.workplaceId,now);
  for(const k of ["currentMedications","previousMedications","allergies"])assert.deepEqual(s.sections.find(x=>x.key===k)?.entries,[]);
  assert.ok(s.sections.find(x=>x.key==="notes")?.entries[0]?.text.includes("No information available."));
});
test("record-detail fetch must match selected patient, session, record and source",()=>{
  assert.equal(authorizedDetail({record:other,facts:[]},sample,route,route.workplaceId,now.getTime()),false);
  assert.throws(()=>buildMedicalSummary({...snapshot,details:[{...details[0]!,record:{...sample,source:"patient_uploaded"}},details[1]!]},route,route.workplaceId,now),/could not be confirmed/);
  assert.throws(()=>buildMedicalSummary({...snapshot,details:[]},route,route.workplaceId,now),/could not be confirmed/);
});
test("wrong workplace, wrong patient, ended and expired access cannot generate a summary",()=>{
  assert.throws(()=>buildMedicalSummary(snapshot,route,"wrong",now),/Access unavailable/);
  assert.throws(()=>buildMedicalSummary({...snapshot,route:{...route,patientId:"patient-b"}},route,route.workplaceId,now),/Access unavailable/);
  assert.throws(()=>buildMedicalSummary({...snapshot,route:{...route,active:false}},route,route.workplaceId,now),/Access unavailable/);
  assert.throws(()=>buildMedicalSummary(snapshot,route,route.workplaceId,new Date(route.expiresAt)),/Access unavailable/);
});
test("download revalidation fingerprint changes on sharing changes, not clock ticks",()=>{
  const s=buildMedicalSummary(snapshot,route,route.workplaceId,now);
  const later=buildMedicalSummary(snapshot,route,route.workplaceId,new Date(now.getTime()+1000));
  assert.equal(summaryFingerprint(s),summaryFingerprint(later));
  const revoked=buildMedicalSummary({...snapshot,records:[sample]},route,route.workplaceId,now);
  assert.notEqual(summaryFingerprint(s),summaryFingerprint(revoked));
});

test("two authorized patients receive different medical summaries and medication status is explicit",()=>{
  const rb:CareRoute={...route,id:"session-b",patientId:"patient-b",label:"Fictional patient B",maskedRef:"CL-••02"};
  const rx=record("rx-b",{patientId:rb.patientId,sessionId:rb.id,kind:"prescription",source:"clinic_verified"});
  const b=buildMedicalSummary({route:rb,records:[rx],details:[{record:rx,facts:[{section:"previousMedications",text:"Fictional stopped sample medication B"}]}]},rb,rb.workplaceId,now);
  const a=buildMedicalSummary(snapshot,route,route.workplaceId,now);
  assert.notEqual(a.patientName,b.patientName);
  assert.ok(JSON.stringify(b).includes("Fictional stopped sample medication B"));
  assert.ok(!JSON.stringify(b).includes("Exact fictional history for patient A"));
  assert.ok(!JSON.stringify(a).includes("Fictional stopped sample medication B"));
  assert.equal(b.sections.find(s=>s.key==="currentMedications")?.entries.length,0);
});
