import { remainingSeconds, visibleRecords } from "../clinical.ts";
import type { CareRoute, SharedRecord } from "../clinical.ts";

export const MAX_REPORT_BYTES=10*1024*1024;
const MAX_TTL=300_000; // shared legacy/mock/emergency port; not doctor signed previews
const DOCTOR_PREVIEW_TTL=60_000;
// Tolerate older signer metadata within its five-second skew allowance, but
// never display beyond 60 seconds. Current Edge reports an earlier usable expiry.
const DOCTOR_SIGNER_BOUND=65_000;
export type ReportMime="application/pdf"|"image/jpeg"|"image/png";
export type ReportFile={id:string;name:string;mime:ReportMime;size:number};
export type ReportFilePreview={file:ReportFile;blob:Blob;expiresAt:string};
export interface AttachmentPort<R> {
  list(record:R):Promise<ReportFile[]>;
  open(record:R,attachmentId:string,signal?:AbortSignal):Promise<ReportFilePreview>;
}
export type ReportFilePort=AttachmentPort<SharedRecord>;
type Scope={patientId:string;sessionId:string;workplaceId:string;recordId:string};
type FileRead={blob:Blob;expiresAt:string};
type Source<S=Scope>={
  list(scope:S):Promise<unknown>;
  read(file:ReportFile,scope:S,deadline:number,signal?:AbortSignal):Promise<FileRead>;
};
const invalid=():never=>{throw Error("Original report unavailable or access expired.");};
const obj=(v:unknown):Record<string,unknown>=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:invalid();
const text=(v:unknown):string=>typeof v==="string"&&v.trim()&&v.length<=255&&!Array.from(v).some(ch=>ch.charCodeAt(0)<32||ch.charCodeAt(0)===127)?v:invalid();
const mime=(v:unknown):ReportMime=>v==="application/pdf"||v==="image/jpeg"||v==="image/png"?v:invalid();
function file(v:unknown):ReportFile{
  const o=obj(v),size=o.size;
  if(typeof size!=="number"||!Number.isSafeInteger(size)||size<1||size>MAX_REPORT_BYTES)return invalid();
  return {id:text(o.id),name:text(o.name),mime:mime(o.mime),size};
}
const sameFile=(a:ReportFile,b:ReportFile)=>a.id===b.id&&a.name===b.name&&a.mime===b.mime&&a.size===b.size;
const expiry=(value:unknown,now:number,max:number)=>{
  const end=typeof value==="string"?Date.parse(value):NaN;
  if(!Number.isFinite(end)||end<=now||end>max)return invalid();
  return end;
};
const signatures:Record<ReportMime,readonly number[]>={
  "application/pdf":[37,80,68,70,45],
  "image/jpeg":[255,216,255],
  "image/png":[137,80,78,71,13,10,26,10],
};
async function checkedBytes(blob:Blob,f:ReportFile){
  if(!(blob instanceof Blob)||blob.size!==f.size||blob.type.toLowerCase()!==f.mime)return invalid();
  const sig=signatures[f.mime],bytes=new Uint8Array(await blob.slice(0,sig.length).arrayBuffer());
  if(sig.some((v,i)=>v!==bytes[i]))return invalid();
}
// Client-side scope and response checks supplement, never replace, B/A authorization.
export function createScopedReportFilePort(source:Source,route:CareRoute,clock=()=>Date.now()):ReportFilePort{
  function scope(record:SharedRecord):Scope{
    if(!remainingSeconds(route,route.workplaceId,clock())||!visibleRecords([record],route,route.workplaceId,clock()).length||
        (record.kind!=="lab"&&record.kind!=="imaging"&&record.kind!=="upload"))return invalid();
    return {patientId:route.patientId,sessionId:route.id,workplaceId:route.workplaceId,recordId:record.id};
  }
  return createVerifiedAttachmentPort(source,scope,()=>Date.parse(route.expiresAt),clock);
}
// Common binary validation, not a shared authorization rule.
export function createVerifiedAttachmentPort<R,S extends Record<string,string>>(source:Source<S>,scope:(record:R)=>S,hardDeadline:()=>number,clock=()=>Date.now()):AttachmentPort<R>{
  async function snapshot(record:R){
    const expected=scope(record),v=obj(await source.list(expected));
    scope(record);
    if(Object.entries(expected).some(([k,x])=>v[k]!==x)||!Array.isArray(v.files)||v.files.length>50)return invalid();
    const deadline=expiry(v.expiresAt,clock(),hardDeadline());
    const files=v.files.map(file);
    if(new Set(files.map(f=>f.id)).size!==files.length)return invalid();
    return {expected,files,deadline};
  }
  return {
    async list(record){try{return (await snapshot(record)).files;}catch{return invalid();}},
    async open(record,id,signal){
      try{
        if(signal?.aborted)return invalid();
        const selected=await snapshot(record),f=selected.files.find(f=>f.id===id);
        if(!f||signal?.aborted)return invalid();
        const limit=Math.min(selected.deadline,clock()+MAX_TTL);
        const result=await source.read(f,selected.expected,limit,signal);
        const end=expiry(result.expiresAt,clock(),limit);
        scope(record);if(signal?.aborted)return invalid();
        await checkedBytes(result.blob,f);
        const refreshed=await snapshot(record);
        if(signal?.aborted||!refreshed.files.some(x=>sameFile(x,f)))return invalid();
        const expiresAt=Math.min(end,refreshed.deadline);
        if(expiresAt<=clock())return invalid();
        return {file:f,blob:result.blob,expiresAt:new Date(expiresAt).toISOString()};
      }catch{return invalid();}
    },
  };
}
export type ReportAttachmentTransport={
  // A/B-owned authorized attachment metadata projection, not getRecord.
  listAuthorizedAttachments(scope:Scope):Promise<unknown>;
  // Doctor-only scoped request. The patient-only B signature remains separate.
  getSignedFileUrl(id:string,scope:Pick<Scope,"sessionId"|"workplaceId">):Promise<{url:string;expiresAt:string}>;
};
/** Expected origin is trusted deployment config, never an attachment response. */
export function createSignedReportFilePort(transport:ReportAttachmentTransport,route:CareRoute,storageOrigin:string,
    clock=()=>Date.now(),request:typeof fetch=fetch):ReportFilePort{
  if(route.accessType!=="appointment")return invalid();
  const configured=new URL(storageOrigin);
  if(configured.protocol!=="https:"||configured.username||configured.password||configured.href!==configured.origin+"/")return invalid();
  return createScopedReportFilePort({
    list:scope=>transport.listAuthorizedAttachments(scope),
    async read(f,scope,limit,signal){
      if(signal?.aborted)return invalid();
      const startedAt=clock();
      const signed=await transport.getSignedFileUrl(f.id,{sessionId:scope.sessionId,workplaceId:scope.workplaceId});
      const receivedAt=clock();
      const end=Math.min(expiry(signed.expiresAt,receivedAt,Math.min(limit,receivedAt+DOCTOR_SIGNER_BOUND)),startedAt+DOCTOR_PREVIEW_TTL);
      if(signal?.aborted||end<=receivedAt||!remainingSeconds(route,route.workplaceId,receivedAt))return invalid();
      const url=new URL(signed.url);
      if(url.origin!==configured.origin||url.username||url.password||url.hash||
        !url.pathname.startsWith("/storage/v1/object/sign/medical-files/")||!url.searchParams.get("token"))return invalid();
      const response=await request(url.href,{method:"GET",credentials:"omit",cache:"no-store",redirect:"error",referrerPolicy:"no-referrer",signal});
      if(!response.ok||response.redirected||!response.body||
        response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase()!==f.mime)return invalid();
      const length=response.headers.get("content-length");
      if(length!==null&&Number(length)!==f.size)return invalid();
      // Stream into the declared bounded buffer. Do not load arbitrary oversized blobs.
      const bytes=new ArrayBuffer(f.size),buffer=new Uint8Array(bytes),reader=response.body.getReader();
      let offset=0;
      try{
        while(true){
          if(signal?.aborted||clock()>=end)return invalid();
          const {done,value}=await reader.read();
          if(signal?.aborted||clock()>=end)return invalid();
          if(done)break;
          if(offset+value.length>f.size)return invalid();
          buffer.set(value,offset);offset+=value.length;
        }
        if(offset!==f.size)return invalid();
      }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
      return {blob:new Blob([bytes],{type:f.mime}),expiresAt:new Date(end).toISOString()};
    },
  },route,clock);
}
