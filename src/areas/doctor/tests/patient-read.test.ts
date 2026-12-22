import test from "node:test";
import assert from "node:assert/strict";
import { createPatientReadPort } from "../backend/patient-read-port.ts";
import { buildMedicalSummary } from "../medical-summary.ts";
import type { SharedRecord, CareRoute } from "../clinical.ts";
const now=Date.parse("2030-01-01T00:00:00Z"),route:CareRoute={id:"session-one",patientId:"patient-one",workplaceId:"hospital-one",label:"Fictional patient one",maskedRef:"CL-**01",visit:"Review",expiresAt:"2030-01-01T00:15:00Z",active:true};
const record:SharedRecord={id:"report-one",patientId:route.patientId,sessionId:route.id,visibility:"shared",status:"active",kind:"lab",source:"lab_submitted",title:"Fictional report",date:"2029-12-01"};
const detail={record,facts:[{section:"laboratory" as const,text:"Recorded fictional result"}]};
const summary=buildMedicalSummary({route,records:[record],details:[detail]},route,route.workplaceId,new Date(now));
const preview={previewId:"preview-one",expiresAt:"2030-01-01T00:05:00Z",route,summary};
test("patient read port uses exact scoped RPC arguments, never client actor or client summary",async()=>{
  const calls:unknown[]=[];
  const port=createPatientReadPort(async(name,args)=>{calls.push([name,args]);return {error:null,data:name==="c_get_patient_chart"?{route,records:[record]}:name==="c_get_record_detail"?detail:preview}},route,()=>now);
  assert.equal((await port.chart()).records[0]?.id,record.id);
  assert.deepEqual((await port.loadRecordDetail(record.id)).facts,detail.facts);
  assert.deepEqual((await port.prepare()).summary,summary);
  assert.equal((await port.authorizeDownload(preview.previewId)).previewId,preview.previewId);
  assert.deepEqual(calls,[["c_get_patient_chart",{patient_id:route.patientId,session_id:route.id}],["c_get_record_detail",{patient_id:route.patientId,session_id:route.id,record_id:record.id}],["c_prepare_medical_summary",{patient_id:route.patientId,session_id:route.id}],["c_authorize_medical_summary_download",{preview_id:preview.previewId}]]);
});
test("patient read rejects mismatched patient, record, token, source or privacy",async()=>{
  for(const r of [{...record,patientId:"other"},{...record,sessionId:"stale"},{...record,visibility:"private"},{...record,source:"unknown"}]){
    const port=createPatientReadPort(async()=>({error:null,data:{route,records:[r]}}),route,()=>now);
    await assert.rejects(()=>port.chart(),{code:"RECORDS_UNAVAILABLE"});
  }
  await assert.rejects(()=>createPatientReadPort(async()=>({error:null,data:detail}),route,()=>now).loadRecordDetail("not-report"),{code:"RECORDS_UNAVAILABLE"});
  await assert.rejects(()=>createPatientReadPort(async()=>({error:null,data:preview}),route,()=>now).authorizeDownload("wrong-preview"),{code:"RECORDS_UNAVAILABLE"});
  await assert.rejects(()=>createPatientReadPort(async()=>({error:null,data:{...preview,summary:{...summary,patientName:"Wrong patient"}}}),route,()=>now).prepare(),{code:"RECORDS_UNAVAILABLE"});
});
test("expired route or export error fails closed; backend raw error never shown",async()=>{
  let requests=0;
  await assert.rejects(()=>createPatientReadPort(async()=>{requests++;return {data:preview,error:null}},route,()=>Date.parse(route.expiresAt)).prepare(),{code:"FORBIDDEN"});
  assert.equal(requests,0);
  const port=createPatientReadPort(async()=>({error:{message:"SUMMARY_CHANGED"},data:null}),route,()=>now);
  await assert.rejects(()=>port.authorizeDownload(preview.previewId),{code:"SUMMARY_CHANGED"});
  await assert.rejects(()=>createPatientReadPort(async()=>({error:{message:"private SQL details"},data:null}),route,()=>now).prepare(),e=>e instanceof Error&&!e.message.includes("private SQL details"));
});

test("shared imaging remains distinct and private imaging is rejected",async()=>{
  for(const visibility of ["shared","private","private_until_shared"]){
    const imaging={...record,kind:"imaging",visibility};
    const port=createPatientReadPort(async()=>({data:{route,records:[imaging]},error:null}),route,()=>now);
    if(visibility==="shared") assert.equal((await port.chart()).records[0]?.kind,"imaging");
    else await assert.rejects(port.chart());
  }
});

test("chart response cannot extend its original appointment grant",async()=>{
  const appointment={...route,accessType:"appointment" as const};
  const port=createPatientReadPort(async()=>({error:null,data:{route:{...appointment,expiresAt:"2030-01-01T01:00:00Z"},records:[record]}}),appointment,()=>now);
  const chart=await port.chart();
  assert.equal(chart.route.accessType,"appointment");
  assert.equal(Date.parse(chart.route.expiresAt),Date.parse(appointment.expiresAt));
});
