import { test } from "node:test";
import assert from "node:assert/strict";
import { findRoutes, remainingSeconds, visibleRecords } from "../clinical.ts";
import type { CareRoute, SharedRecord } from "../clinical.ts";
const now=Date.UTC(2026,11,19,6);
const route:CareRoute={id:"visit",patientId:"test",label:"Sample",visit:"Today",maskedRef:"••42",workplaceId:"city",active:true,expiresAt:new Date(now+60000).toISOString()};
const record:SharedRecord={id:"report",patientId:"test",sessionId:"visit",title:"Sample",date:"19 Dec",kind:"lab",source:"lab_submitted",visibility:"shared",status:"active"};
test("search restricts active workplace before matching",()=>{
  assert.deepEqual(findRoutes([route,{...route,workplaceId:"other"},{...route,active:false}],"city",now," sAm "),[route]);
});
test("expiry boundary hides records and routes",()=>{
  assert.equal(remainingSeconds(route,"city",now),60);
  assert.deepEqual(visibleRecords([record],route,"city",now+60000),[]);
  assert.deepEqual(findRoutes([route],"city",now+60000,""),[]);
});
test("invalid expiration fails closed",()=>{
  assert.equal(remainingSeconds({...route,expiresAt:"invalid"},"city",now),0);
});
test("private and accepted but unshared reports are excluded",()=>{
  assert.deepEqual(visibleRecords([record,{...record,visibility:"private"},{...record,visibility:"private_until_shared"}],route,"city",now),[record]);
});
test("stale patient or session responses are excluded",()=>{
  assert.deepEqual(visibleRecords([{...record,patientId:"other"},{...record,sessionId:"stale"}],route,"city",now),[]);
});
test("quarantined and pending reports stay out of groups",()=>{
  assert.deepEqual(visibleRecords([{...record,status:"pending"},{...record,status:"quarantined"}],route,"city",now),[]);
});
