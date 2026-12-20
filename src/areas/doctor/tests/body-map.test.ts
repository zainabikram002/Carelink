import test from "node:test";
import assert from "node:assert/strict";
import { filterRegionalRecords, bodyMarkers, bodyRegions, currentBodyChart, recordsForBodyRegion, regionOf } from "../body-map.ts";
import { authorizedDetail } from "../clinical.ts";
import type { CareRoute, SharedRecord } from "../clinical.ts";
import { createPatientReadPort } from "../backend/patient-read-port.ts";
const now=Date.parse("2030-01-01T00:00:00Z");
const route:CareRoute={id:"session-one",patientId:"patient-one",workplaceId:"hospital-one",label:"Fictional patient",maskedRef:"CL-**01",visit:"Review",expiresAt:"2030-01-01T00:15:00Z",active:true};
const record:SharedRecord={id:"report-one",patientId:route.patientId,sessionId:route.id,visibility:"shared",status:"active",kind:"lab",source:"lab_submitted",title:"Fictional chest report",date:"2029-12-01",bodyRegion:"Chest"};
test("body region mapping reads explicit labels, never record titles; unknown stays unclassified",()=>{
  assert.equal(regionOf("Right knee"),"Lower limbs");
  assert.equal(regionOf("  brain "),"Head & neck");
  assert.equal(regionOf("Lumbar spine"),"Back & spine");
  assert.equal(regionOf("General/Systemic"),"General/Systemic");
  for(const x of [undefined,null,"","Unspecified","knee and heart pain","unknown"])assert.equal(regionOf(x),"Unclassified");
  assert.equal(recordsForBodyRegion([{...record,bodyRegion:null}],route,route.workplaceId,now,"Chest").length,0);
  assert.equal(recordsForBodyRegion([{...record,bodyRegion:null}],route,route.workplaceId,now,"Unclassified").length,1);
});
test("regional counts exclude private, pending, quarantined, another patient and stale session",()=>{
  const rows:SharedRecord[]=[record,{...record,id:"private",visibility:"private"},{...record,id:"unshared",visibility:"private_until_shared"},{...record,id:"pending",status:"pending"},{...record,id:"quarantine",status:"quarantined"},{...record,id:"other",patientId:"other"},{...record,id:"stale",sessionId:"old"},{...record,id:"knee",bodyRegion:"Right knee"}];
  assert.deepEqual(recordsForBodyRegion(rows,route,route.workplaceId,now,"Chest").map(r=>r.id),[record.id]);
  assert.deepEqual(recordsForBodyRegion(rows,route,route.workplaceId,now,"Lower limbs").map(r=>r.id),["knee"]);
  assert.equal(recordsForBodyRegion(rows,route,route.workplaceId,now,"All shared records").length,2);
  assert.deepEqual(recordsForBodyRegion(rows,route,"different",now,"All shared records"),[]);
  assert.deepEqual(recordsForBodyRegion(rows,route,route.workplaceId,Date.parse(route.expiresAt),"Chest"),[]);
});
test("front and back marker controls refer only to defined region filters",()=>{
  assert.equal(bodyMarkers.Front.length,8);
  assert.equal(bodyMarkers.Back.length,6);
  for(const m of [...bodyMarkers.Front,...bodyMarkers.Back])assert(bodyRegions.includes(m.region)&&m.x>0&&m.x<100&&m.y>0&&m.y<100);
});
test("wrong route or invalid current scope cannot render regional chart; stale detail region is excluded",()=>{
  for(const changed of [{...route,id:"stale"},{...route,patientId:"other"},{...route,workplaceId:"other"},{...route,active:false},{...route,expiresAt:"2000-01-01"}])
    assert.throws(()=>currentBodyChart({route:changed,records:[record]},route,route.workplaceId,now),/Access unavailable/);
  assert.deepEqual(currentBodyChart({route,records:[record]},route,route.workplaceId,now),[record]);
  assert.equal(authorizedDetail({record:{...record,bodyRegion:"Lower limbs"},facts:[]},record,route,route.workplaceId,now),false);
});
test("read adapter carries only explicit bounded region metadata and rejects malformed projections",async()=>{
  const call=(r:unknown)=>createPatientReadPort(async()=>({data:{route,records:[r]},error:null}),route,()=>now);
  assert.equal((await call(record).chart()).records[0]?.bodyRegion,"Chest");
  assert.equal((await call({...record,bodyRegion:undefined}).chart()).records[0]?.bodyRegion,null);
  await assert.rejects(()=>call({...record,bodyRegion:{label:"Chest"}}).chart(),{code:"RECORDS_UNAVAILABLE"});
  await assert.rejects(()=>call({...record,bodyRegion:"x".repeat(101)}).chart(),{code:"RECORDS_UNAVAILABLE"});
});

test("laboratory and imaging filter includes both report kinds",()=>{
  assert.equal(filterRegionalRecords([record,{...record,id:"scan",kind:"imaging"}],"","lab").length,2);
});
