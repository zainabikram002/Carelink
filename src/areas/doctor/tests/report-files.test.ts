import {test} from "node:test";
import assert from "node:assert/strict";
import {createSignedReportFilePort,createScopedReportFilePort,MAX_REPORT_BYTES} from "../backend/report-file-port.ts";
import type {CareRoute,SharedRecord} from "../clinical.ts";
const now=Date.parse("2026-12-19T10:00:00Z"), after=(ms:number)=>new Date(now+ms).toISOString();
const route:CareRoute={id:"session",patientId:"patient",workplaceId:"hospital",accessType:"appointment",label:"Fictional",visit:"Consultation",maskedRef:"CL-***42",expiresAt:after(600_000),active:true};
const record:SharedRecord={id:"record",patientId:route.patientId,sessionId:route.id,kind:"lab",title:"Fictional report",date:"2026-12-19",visibility:"shared",status:"active",source:"lab_submitted"};
const raw=new Uint8Array([37,80,68,70,45,49,46,52,10,65,66]);
const f={id:"attachment",name:"original.pdf",mime:"application/pdf",size:raw.length};
const meta=()=>({patientId:route.patientId,sessionId:route.id,workplaceId:route.workplaceId,recordId:record.id,expiresAt:route.expiresAt,files:[f]});
const origin="https://storage.example.test";
const good=origin+"/storage/v1/object/sign/medical-files/sample/original.pdf?token=fictional";
const response=()=>new Response(raw,{headers:{"content-type":"application/pdf","content-length":String(raw.length)}});
test("protected original file port requests only the listed attachment and returns identical bytes",async()=>{
  let lists=0;const sign:unknown[]=[];
  const port=createSignedReportFilePort({
    async listAuthorizedAttachments(scope){lists++;assert.deepEqual(scope,{patientId:"patient",sessionId:"session",workplaceId:"hospital",recordId:"record"});return meta();},
    async getSignedFileUrl(id,scope){sign.push([id,scope]);return {url:good,expiresAt:after(65_000)};}
  },route,origin,()=>now,async (u,init)=>{
    assert.equal(u,good);assert.equal(init?.credentials,"omit");assert.equal(init?.redirect,"error");assert.equal(init?.cache,"no-store");assert.equal(init?.referrerPolicy,"no-referrer");return response();
  });
  assert.deepEqual(await port.list(record),[f]);
  const result=await port.open(record,f.id);
  assert.deepEqual(new Uint8Array(await result.blob.arrayBuffer()),raw);
  assert.equal(result.expiresAt,after(60_000));assert.equal(lists,3);assert.deepEqual(sign,[[f.id,{sessionId:route.id,workplaceId:route.workplaceId}]]);
});
test("wrong patient/session, private, pending and unrelated attachment are rejected before signing",async()=>{
  let signed=0;
  const port=createSignedReportFilePort({async listAuthorizedAttachments(){return meta();},async getSignedFileUrl(){signed++;throw Error("not expected");}},route,origin,()=>now);
  for(const r of [{...record,patientId:"other"},{...record,sessionId:"old"},{...record,visibility:"private" as const},{...record,status:"quarantined" as const},{...record,kind:"diagnosis" as const}]){
    await assert.rejects(port.list(r),/unavailable/);
  }
  await assert.rejects(port.open(record,"other"),/unavailable/);assert.equal(signed,0);
});
test("malformed metadata, duplicate ids, oversized files and wrong scopes fail closed",async()=>{
  for(const value of [{...meta(),patientId:"other"},{...meta(),workplaceId:"other"},{...meta(),recordId:"other"},{...meta(),expiresAt:after(600_001)},{...meta(),files:[f,f]},{...meta(),files:[{...f,size:MAX_REPORT_BYTES+1}]},{...meta(),files:[{...f,mime:"text/html"}]}]){
    const port=createScopedReportFilePort({async list(){return value;},async read(){throw Error("not expected");}},route,()=>now);
    await assert.rejects(port.list(record),/unavailable/);
  }
});
test("untrusted URLs, public links and expired or excessive signed lifetimes never fetch",async()=>{
  const bad=[{url:"https://evil.example.test/storage/v1/object/sign/medical-files/a?token=x",expiresAt:after(1000)},{url:origin+"/storage/v1/object/public/medical-files/a",expiresAt:after(1000)},{url:origin+"/storage/v1/object/sign/other/a?token=x",expiresAt:after(1000)},{url:origin+"/storage/v1/object/sign/medical-files/a",expiresAt:after(1000)},{url:good,expiresAt:after(65_001)},{url:good,expiresAt:after(0)}];
  for(const signed of bad){
    let fetched=false;
    const port=createSignedReportFilePort({async listAuthorizedAttachments(){return meta();},async getSignedFileUrl(){return signed;}},route,origin,()=>now,async()=>{fetched=true;return response();});
    await assert.rejects(port.open(record,f.id),/unavailable/);assert.equal(fetched,false);
  }
});
test("stream size and magic bytes are validated and hostile MIME is not rendered",async()=>{
  for(const get of [()=>new Response(raw,{headers:{"content-type":"text/html"}}),()=>new Response(new Uint8Array(raw.length+1),{headers:{"content-type":"application/pdf"}}),()=>new Response(new Uint8Array(raw.length),{headers:{"content-type":"application/pdf"}}),()=>new Response(raw.slice(0,-1),{headers:{"content-type":"application/pdf"}})]){
    const port=createSignedReportFilePort({async listAuthorizedAttachments(){return meta();},async getSignedFileUrl(){return {url:good,expiresAt:after(60_000)};}},route,origin,()=>now,async()=>get());
    await assert.rejects(port.open(record,f.id),/unavailable/);
  }
});
test("permission changes during download, expiry, cancellation and wrong attachment revisions fail closed",async()=>{
  for(const mode of ["revoked","expired","cancelled","changed"]){
    let checked=0,clock=now;const stop=new AbortController();
    const port=createScopedReportFilePort({
      async list(){checked++;if(mode==="revoked"&&checked>1)throw Error("denied");if(mode==="changed"&&checked>1)return {...meta(),files:[{...f,name:"changed.pdf"}]};return meta();},
      async read(){if(mode==="expired")clock=now+600_000;if(mode==="cancelled")stop.abort();return{blob:new Blob([raw],{type:"application/pdf"}),expiresAt:after(300_000)};}
    },route,()=>clock);
    await assert.rejects(port.open(record,f.id,stop.signal),/unavailable/);
  }
});


test("a late signer response cannot extend the 60-second local preview budget",async()=>{
  let clock=now;
  const port=createSignedReportFilePort({async listAuthorizedAttachments(){return meta();},
    async getSignedFileUrl(){clock+=20_000;return {url:good,expiresAt:after(85_000)};}},route,origin,()=>clock,async()=>response());
  assert.equal((await port.open(record,f.id)).expiresAt,after(60_000));
});
test("cancelled or expired requests never fetch a late signed URL",async()=>{
  for(const mode of ["abort","timeout","expired"]){
    let clock=now,fetches=0;const stop=new AbortController();
    const port=createSignedReportFilePort({async listAuthorizedAttachments(){return meta();},
      async getSignedFileUrl(){if(mode==="abort")stop.abort();else clock+=mode==="timeout"?60_001:600_001;
        return {url:good,expiresAt:new Date(clock+15_000).toISOString()};}},route,origin,()=>clock,async()=>{fetches++;return response();});
    await assert.rejects(port.open(record,f.id,stop.signal),/unavailable/);assert.equal(fetches,0);
  }
});
test("an appointment deadline is authoritative and lookup cannot use the doctor signed port",async()=>{
  const short={...route,expiresAt:after(30_000)};
  let fetches=0;const transport={async listAuthorizedAttachments(){return {...meta(),expiresAt:short.expiresAt};},
    async getSignedFileUrl(){return {url:good,expiresAt:after(31_000)};}};
  assert.throws(()=>createSignedReportFilePort(transport,{...route,accessType:"lookup"},origin,()=>now),/unavailable/);
  const port=createSignedReportFilePort(transport,short,origin,()=>now,async()=>{fetches++;return response();});
  await assert.rejects(port.open(record,f.id),/unavailable/);assert.equal(fetches,0);
});
