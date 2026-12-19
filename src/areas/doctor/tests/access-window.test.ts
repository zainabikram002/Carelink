import {test} from "node:test";
import assert from "node:assert/strict";
import {appointmentAccessWindow,nextChartExpiry} from "../access-window.ts";
import {canEnterLookup,normalizeLookupRows,validLookup} from "../lookup.ts";
import {createLookupPort} from "../backend/lookup-port.ts";
const start="2030-01-02T00:00:00Z",t=Date.parse(start),day=86400000;
test("appointment window is exact at minus and plus 24h, terminal states fail closed",()=>{
  assert.equal(appointmentAccessWindow("booked",start,t-day-1),null);
  assert.equal(appointmentAccessWindow("booked",start,t-day)?.opensAt,t-day);
  assert.equal(appointmentAccessWindow("booked",start,t+day-1)?.closesAt,t+day);
  assert.equal(appointmentAccessWindow("booked",start,t+day),null);
  for(const state of ["completed","cancelled","no_show"])assert.equal(appointmentAccessWindow(state,start,t),null);
  assert.equal(appointmentAccessWindow("booked","invalid",t),null);
});
test("activity cannot extend a session past the hard deadline",()=>{
  assert.equal(nextChartExpiry(t+day,t),new Date(t+900000).toISOString());
  assert.equal(nextChartExpiry(t+1000,t),new Date(t+1000).toISOString());
  assert.equal(nextChartExpiry(t,t),null);
});
test("lookup inputs and approved state are validated; pending never authorizes",async()=>{
  const row={id:"x",maskedRef:"CL-**42",reason:"Fictional follow-up review",status:"approved" as const,createdAt:start,expiresAt:new Date(t+1000).toISOString()};
  assert(validLookup("CL-DEMO-0042",row.reason));assert(!validLookup("CL-DEMO-0042","short"));
  assert(canEnterLookup(row,t));assert(!canEnterLookup(row,t+1000));assert(!canEnterLookup({...row,status:"pending"},t));
  assert.throws(()=>normalizeLookupRows([row,row]));
  const calls:unknown[]=[];
  const p=createLookupPort(async(name,args)=>{calls.push([name,args]);return {data:{id:"x",status:"pending"},error:null}},{type:"hospital",id:"h"},{list:async()=>[row],enter:async()=>({sessionId:"s"})});
  assert.deepEqual(await p.request("CL-DEMO-0042",row.reason),{id:"x",status:"pending"});
  assert.deepEqual(calls,[["request_access",{patient_ref:"CL-DEMO-0042",type:"lookup",reason:row.reason,ctx:{type:"hospital",id:"h"}}]]);
  assert.deepEqual(await p.enter("x"),{sessionId:"s"});
});
import {checkedEmergencyDetail,type EmergencyOpenView} from "../emergency.ts";
import {filterRegionalRecords} from "../body-map.ts";
import type {SharedRecord} from "../clinical.ts";
test("emergency details require matching session, patient reference, category and live scope",()=>{
  const r={id:"r",title:"Private fictional report",date:"2030-01-01",category:"lab",visibility:"private" as const};
  const v:EmergencyOpenView={status:"active",sessionId:"s",patientRef:"p",maskedRef:"CL-**42",workplaceId:"h",expiresAt:new Date(t+3600000).toISOString(),level:"private",privateCategory:"lab",summary:{bloodGroup:null,allergies:[],chronicConditions:[],currentMedications:[],implants:[],organDonor:null,emergencyContact:null,recentSharedDiagnoses:[]},records:[r]};
  const d={sessionId:"s",patientRef:"p",workplaceId:"h",record:r,facts:["Existing fictional fact"]};
  assert.deepEqual(checkedEmergencyDetail(d,v,"r",t),d);
  assert.throws(()=>checkedEmergencyDetail(d,{...v,level:"shared"},"r",t));
  assert.throws(()=>checkedEmergencyDetail(d,{...v,privateCategory:"diagnosis"},"r",t));
  assert.throws(()=>checkedEmergencyDetail({...d,patientRef:"other"},v,"r",t));
  assert.throws(()=>checkedEmergencyDetail(d,v,"r",t+3600000));
});
test("regional filtering searches existing records and sorts newest first",()=>{
  const row:SharedRecord={id:"r",title:"Chest imaging",date:"2030-01-01",bodyRegion:"Chest",kind:"lab",patientId:"p",sessionId:"s",source:"lab_submitted",visibility:"shared",status:"active"};
  const rows=[row,{...row,id:"recent",date:"2030-01-02"},{...row,id:"other",kind:"diagnosis" as const}];
  assert.deepEqual(filterRegionalRecords(rows,"chest","lab").map(r=>r.id),["recent","r"]);
  assert.deepEqual(filterRegionalRecords(rows,"unmatched","all"),[]);
});
import {createEmergencyReportFiles} from "../backend/emergency-report-files.ts";
test("emergency attachment needs exact authorized category, scope and live session",async()=>{
  const r={id:"r",title:"Private fictional lab",date:"2030-01-01",category:"lab",visibility:"private" as const};
  const v:EmergencyOpenView={status:"active",sessionId:"s",patientRef:"p",maskedRef:"CL-**42",workplaceId:"h",expiresAt:new Date(t+3600000).toISOString(),level:"private",privateCategory:"lab",summary:{bloodGroup:null,allergies:[],chronicConditions:[],currentMedications:[],implants:[],organDonor:null,emergencyContact:null,recentSharedDiagnoses:[]},records:[r]};
  const bytes=new Uint8Array([37,80,68,70,45,49,46,55]);
  const f={id:"x",name:"test.pdf",mime:"application/pdf",size:bytes.length};
  let lists=0,now=t;
  const source={async list(scope:{sessionId:string;patientRef:string;workplaceId:string;recordId:string}){lists++;return {...scope,files:[f],expiresAt:v.expiresAt}},async read(){return {blob:new Blob([bytes],{type:f.mime}),expiresAt:new Date(t+1000).toISOString()}}};
  const p=createEmergencyReportFiles(source,v,()=>now);
  assert.deepEqual(new Uint8Array(await (await p.open(r,"x")).blob.arrayBuffer()),bytes);
  const count=lists;
  for(const level of ["summary","shared"] as const)await assert.rejects(createEmergencyReportFiles(source,{...v,level},()=>now).list(r));
  await assert.rejects(createEmergencyReportFiles(source,{...v,privateCategory:"diagnosis"},()=>now).list(r));
  now=t+3600000;await assert.rejects(p.list(r));
  assert.equal(lists,count);
});
