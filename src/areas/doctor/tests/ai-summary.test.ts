import { test } from "node:test";
import assert from "node:assert/strict";
import { doctorSummaryTask,doctorSummarySchemaVersion,deterministicDoctorSummary,prepareDoctorSummary,validateDoctorSummary,generateCheckedDoctorOverview } from "../ai-summary.ts";
import { doctorAiScopeKey } from "../ai-scope.ts";
import { explainAuthorizedReport,readCheckedLabExplanation,classifyLabRange } from "../lab-explanation.ts";
import type { CareRoute,SharedRecord,RecordDetail } from "../clinical.ts";

const now=Date.parse("2026-12-21T08:00:00Z");
const route:CareRoute={id:"s-a",workplaceId:"work-a",patientId:"p-a",label:"Fictional A",maskedRef:"CL-••-A",visit:"appointment",accessType:"appointment",expiresAt:new Date(now+60000).toISOString(),active:true};
const record:SharedRecord={id:"r-a",patientId:route.patientId,sessionId:route.id,title:"Consultation A",date:"2026-12-20T10:00:00Z",kind:"consultation",source:"hospital_verified",visibility:"shared",status:"active"};
const detail:RecordDetail={record,facts:[{section:"consultations",text:"Recorded observation A."},{section:"allergies",text:"Recorded allergy A."}]};
const lab:SharedRecord={...record,id:"lab-a",title:"Fictional lab report A",kind:"lab",source:"lab_submitted"};
const row={testName:"Fictional measurement",value:5,unit:"sample unit",referenceText:"6–10 sample unit",referenceLow:6,referenceHigh:10};
const labDetail=(value:unknown):RecordDetail=>({record:lab,facts:[{section:"laboratory",text:JSON.stringify(value)}]});
const clock=()=>now;
const snapshot={route,records:[record],details:[detail]};
const prepare=()=>prepareDoctorSummary(snapshot,route,route.workplaceId,new Date(now));
const explain=(measurement:unknown)=>explainAuthorizedReport(labDetail([measurement]),lab,route,route.workplaceId,now)[0]!;
const transport={async generate(r:ReturnType<typeof prepare>){return deterministicDoctorSummary(r);}};

test("exact authorized facts, source provenance and known canonical topics",()=>{
  const req=prepare();
  assert.equal(req.task,doctorSummaryTask);assert.equal(req.schemaVersion,doctorSummarySchemaVersion);
  assert.equal(req.patientId,route.patientId);assert.equal(req.sessionId,route.id);
  const sections=validateDoctorSummary(deterministicDoctorSummary(req),req);
  assert.equal(sections.find(s=>s.key==="allergies")?.entries[0]?.text,"Recorded allergy A.");
  assert.equal(sections.find(s=>s.key==="consultations")?.entries[0]?.source,"Hospital verified");
  assert.equal(sections.find(s=>s.key==="consultations")?.entries[0]?.recordId,record.id);
});
test("same countdown/new array does not invalidate result; scope changes do",()=>{
  const k=doctorAiScopeKey(route,"work-a",[record]);
  assert.equal(k,doctorAiScopeKey({...route},"work-a",[{...record}]));
  for(const r of [{...route,id:"s-b"},{...route,patientId:"p-b"},{...route,workplaceId:"work-b"},{...route,active:false},{...route,expiresAt:new Date(now+100).toISOString()},{...route,accessType:"lookup" as const}])assert.notEqual(k,doctorAiScopeKey(r,"work-a",[record]));
  assert.notEqual(k,doctorAiScopeKey(route,"work-a",[{...record,visibility:"private"}]));
});
test("wrong patient, workplace, inactive, expired, lookup or unspecified route fail closed",()=>{
  for(const r of [{...route,patientId:"p-b"},{...route,workplaceId:"work-b"},{...route,active:false},{...route,expiresAt:new Date(now).toISOString()},{...route,accessType:"lookup" as const},{...route,accessType:undefined}])
    assert.throws(()=>prepareDoctorSummary({...snapshot,route:r},r,"work-a",new Date(now)));
});
test("snapshot route identity and expiry must match expected route",()=>{
  assert.throws(()=>prepareDoctorSummary({...snapshot,route:{...route,expiresAt:new Date(now+100).toISOString()}},route,"work-a",new Date(now)));
});
test("private, pending, quarantined, foreign patient/session never enter the overview",()=>{
  for(const r of [{...record,visibility:"private" as const},{...record,visibility:"private_until_shared" as const},{...record,status:"pending" as const},{...record,status:"quarantined" as const},{...record,patientId:"p-b"},{...record,sessionId:"s-b"}])
    assert.throws(()=>prepareDoctorSummary({route,records:[r],details:[{...detail,record:r}]},route,"work-a",new Date(now)));
});
test("missing, duplicate, extra, and changed detail rejected",()=>{
  for(const details of [[],[detail,detail],[{...detail,record:{...record,id:"r-b"}}],[{...detail,record:{...record,source:"patient_uploaded" as const}}],[{...detail,record:{...record,reviewed:true}}]])
    assert.throws(()=>prepareDoctorSummary({...snapshot,details},route,"work-a",new Date(now)));
});
test("provider cannot add text, invent headings, change section, repeat or omit facts",()=>{
  const req=prepare(),out=deterministicDoctorSummary(req);
  for(const val of [
    {...out,notice:"Invented conclusion"}, {...out,sections:[{key:"diagnosis",factRefs:["fact-1"]}]},
    {...out,sections:[{key:"consultations",title:"New diagnosis",factRefs:["fact-1"]}]},
    {...out,sections:[{key:"conditions",factRefs:["fact-1"]},{key:"allergies",factRefs:["fact-2"]}]},
    {...out,sections:[{key:"consultations",factRefs:["fact-1","fact-1"]},{key:"allergies",factRefs:["fact-2"]}]},
    {...out,sections:[{key:"consultations",factRefs:["made-up"]},{key:"allergies",factRefs:["fact-2"]}]},
    {...out,sections:[]}, {...out,schemaVersion:"0"}])
    assert.throws(()=>validateDoctorSummary(val,req));
});
test("no information is not an inferred diagnosis or absence of allergies",()=>{
  const req=prepareDoctorSummary({...snapshot,details:[{record,facts:[]}]},route,"work-a",new Date(now));
  assert.equal(req.sourceFacts.length,0);
  assert.ok(validateDoctorSummary(deterministicDoctorSummary(req),req).every(s=>s.entries.length===0));
});
test("two patients get distinct exact records",()=>{
  const second={...route,id:"s-b",patientId:"p-b",label:"Fictional B"};
  const b={...record,id:"r-b",patientId:"p-b",sessionId:"s-b",title:"Consultation B"};
  const req=prepareDoctorSummary({route:second,records:[b],details:[{record:b,facts:[{section:"consultations",text:"Recorded observation B."}]}]},second,"work-a",new Date(now));
  assert.match(JSON.stringify(req.sourceFacts),/observation B/);assert.doesNotMatch(JSON.stringify(req.sourceFacts),/observation A/);
});
test("generation re-reads authorized detail before publishing",async()=>{
  let calls=0;
  const result=await generateCheckedDoctorOverview(route,"work-a",[record],async()=>{calls++;return detail;},transport,()=>true,clock);
  assert.equal(calls,2);assert.equal(result.fallback,false);assert.equal(result.recordCount,1);
});
test("invalid response safely falls back only to revalidated source facts",async()=>{
  const result=await generateCheckedDoctorOverview(route,"work-a",[record],async()=>detail,{async generate(){return {unsupported:true};}},()=>true,clock);
  assert.equal(result.fallback,true);assert.equal(result.sections.find(s=>s.key==="allergies")?.entries[0]?.text,"Recorded allergy A.");
});
test("revoked/changed content on second read rejects even when first read was valid",async()=>{
  let calls=0;
  await assert.rejects(generateCheckedDoctorOverview(route,"work-a",[record],async()=>++calls===1?detail:{...detail,facts:[]},transport,()=>true,clock));
});
test("patient switch while generating discards pending result",async()=>{
  let active=true;
  await assert.rejects(generateCheckedDoctorOverview(route,"work-a",[record],async()=>detail,{async generate(req){active=false;return deterministicDoctorSummary(req);}},()=>active,clock));
});
test("expiry while detail request is pending fails closed",async()=>{
  let time=now;
  await assert.rejects(generateCheckedDoctorOverview(route,"work-a",[record],async()=>{time=now+60000;return detail;},transport,()=>true,()=>time));
});
test("no unauthorized report request sent on invalid route",async()=>{
  let calls=0;
  await assert.rejects(generateCheckedDoctorOverview({...route,active:false},"work-a",[record],async()=>{calls++;return detail;},transport,()=>true,clock));
  assert.equal(calls,0);
});
test("report-specific comparisons lower, equal bounds, within and above",()=>{
  for(const [value,expected] of [[5,"below"],[6,"within"],[8,"within"],[10,"within"],[11,"above"]] as const)assert.equal(explain({...row,value}).classification,expected);
});
test("same value with different reported range gets different result",()=>{
  assert.equal(explain(row).classification,"below");
  assert.equal(explain({...row,referenceText:"4–8 sample unit",referenceLow:4,referenceHigh:8}).classification,"within");
});
test("source-provided units and original reference text are preserved",()=>{
  const r=explain(row);assert.equal(r.unit,row.unit);assert.equal(r.referenceRange,row.referenceText);assert.equal(r.value,"5");assert.match(r.sourceReference,/Lab submitted/);
});
test("missing range, unit mismatch, conflicting bounds, flag conflict are indeterminate",()=>{
  for(const r of [{...row,referenceText:undefined},{...row,unit:undefined},{...row,referenceText:"6–10 other unit"},{...row,referenceUnit:"other unit"},{...row,referenceLow:4},{...row,flag:"normal"},{...row,referenceText:"6–10"},{...row,referenceText:"6–10 sample unit (adult)"}])
    assert.equal(explain(r).classification,"not-comparable");
});
test("nonnumeric, qualified, hexadecimal and scientific notation strings aren't guessed",()=>{
  for(const value of ["positive","<5","0x8","8e0","7,5","not detected"])assert.equal(explain({...row,value}).classification,"not-comparable");
});
test("explicit single inclusive bound is compared; ambiguous or exclusive bound isn't guessed",()=>{
  assert.equal(explain({...row,referenceText:"≥ 6 sample unit",referenceHigh:undefined}).classification,"below");
  assert.equal(explain({...row,referenceText:"≤ 10 sample unit",referenceLow:undefined}).classification,"within");
  assert.equal(explain({...row,referenceText:"> 6 sample unit",referenceHigh:undefined}).classification,"not-comparable");
  assert.equal(classifyLabRange(5), "not-comparable");assert.equal(classifyLabRange(5,10,6),"not-comparable");
});
test("explicit referenceUnit allows matching numeric text without duplicate unit",()=>{
  assert.equal(explain({...row,referenceText:"6–10",referenceUnit:row.unit}).classification,"below");
});
test("malformed structured values and arbitrary unstructured report do not invent results",()=>{
  assert.throws(()=>explain({testName:"X",value:5,unknown:"invented"}));
  assert.throws(()=>explainAuthorizedReport({...labDetail([]),facts:[{section:"laboratory",text:"Unstructured report."}]},lab,route,"work-a",now));
});
test("report explanation is scoped and denies other patient or private report",()=>{
  assert.throws(()=>explainAuthorizedReport(labDetail([row]),{...lab,patientId:"p-b"},route,"work-a",now));
  assert.throws(()=>explainAuthorizedReport(labDetail([row]),{...lab,visibility:"private"},route,"work-a",now));
});
test("structured report appears as readable comparison, not raw JSON; original unchanged",()=>{
  const d=labDetail([row]),original=JSON.stringify(d);
  const req=prepareDoctorSummary({route,records:[lab],details:[d]},route,"work-a",new Date(now));
  assert.match(req.sourceFacts[0]!.text,/below the range/);assert.doesNotMatch(req.sourceFacts[0]!.text,/"testName"/);
  assert.equal(JSON.stringify(d),original);
});
test("report second read protects changed result and stale selection",async()=>{
  let calls=0;
  await assert.rejects(readCheckedLabExplanation(lab,route,"work-a",async()=>labDetail([{...row,value:++calls}]),()=>true,clock));
  let active=true;
  await assert.rejects(readCheckedLabExplanation(lab,route,"work-a",async()=>{active=false;return labDetail([row]);},()=>active,clock));
});
test("report revalidation succeeds only for the same selected authorized facts",async()=>{
  const result=await readCheckedLabExplanation(lab,route,"work-a",async()=>labDetail([row]),()=>true,clock);
  assert.equal(result[0]?.classification,"below");
});
