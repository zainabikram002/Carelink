import type { RpcTransport } from "../../booking/backend/rpc.ts";
import type { CareRoute, SharedRecord, RecordDetail } from "../clinical.ts";
import { remainingSeconds, summarySections } from "../clinical.ts";
import type { MedicalSummary } from "../medical-summary.ts";
import { sourceLabels } from "../medical-summary.ts";
export type SummaryPreview={previewId:string;expiresAt:string;route:CareRoute;summary:MedicalSummary};
export interface SummaryReadPort{
  prepare():Promise<SummaryPreview>;
  authorizeDownload(previewId:string):Promise<SummaryPreview>;
}
export class PatientReadError extends Error{
  code:string;
  constructor(code:string){super(code==="SUMMARY_CHANGED"?"Shared records changed. Generate and review a new summary.":"Current authorized records could not be confirmed.");this.code=code;}
}
const invalid=():never=>{throw new PatientReadError("RECORDS_UNAVAILABLE");};
const obj=(v:unknown):Record<string,unknown>=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:invalid();
const str=(v:unknown):string=>typeof v==="string"&&v.trim()?v:invalid();
const list=<T>(v:unknown,parse:(x:unknown)=>T):T[]=>Array.isArray(v)?v.map(parse):invalid();
const date=(v:unknown):string=>{const s=str(v);return Number.isFinite(Date.parse(s))?s:invalid();};
export function createPatientReadPort(rpc:RpcTransport,expected:CareRoute,clock=()=>Date.now()){
  const scope={patient_id:expected.patientId,session_id:expected.id};
  const active=()=>{if(!remainingSeconds(expected,expected.workplaceId,clock()))throw new PatientReadError("FORBIDDEN");};
  async function call(name:string,args:Record<string,unknown>){
    active();
    let result:Awaited<ReturnType<RpcTransport>>;
    try{result=await rpc(name,args);}catch{return invalid();}active();
    if(result.error){const code=result.error.message??"";throw new PatientReadError(["FORBIDDEN","SUMMARY_CHANGED","RECORDS_UNAVAILABLE"].includes(code)?code:"RECORDS_UNAVAILABLE");}
    return obj(result.data);
  }
  function route(x:unknown):CareRoute{
    const r=obj(x);
    const out={id:str(r.id),workplaceId:str(r.workplaceId),patientId:str(r.patientId),label:str(r.label),maskedRef:str(r.maskedRef),visit:str(r.visit),expiresAt:date(r.expiresAt),accessType:expected.accessType,active:r.active===true};
    if(out.id!==expected.id||out.patientId!==expected.patientId||out.workplaceId!==expected.workplaceId||!remainingSeconds(out,expected.workplaceId,clock()))return invalid();
    return {...out,expiresAt:new Date(Math.min(Date.parse(out.expiresAt),Date.parse(expected.expiresAt))).toISOString()};
  }
  function record(x:unknown):SharedRecord{
    const r=obj(x);
    if(r.patientId!==expected.patientId||r.sessionId!==expected.id||r.visibility!=="shared"||r.status!=="active"||
      !["consultation","diagnosis","prescription","lab","imaging","upload"].includes(String(r.kind))||typeof r.source!=="string"||!Object.hasOwn(sourceLabels,r.source)||(r.bodyRegion!==undefined&&r.bodyRegion!==null&&(typeof r.bodyRegion!=="string"||r.bodyRegion.length>100)))return invalid();
    return {id:str(r.id),patientId:expected.patientId,sessionId:expected.id,title:str(r.title),date:date(r.date),kind:r.kind as SharedRecord["kind"],source:r.source as SharedRecord["source"],visibility:"shared",status:"active",reviewed:r.reviewed===true,bodyRegion:typeof r.bodyRegion==="string"?r.bodyRegion:null};
  }
  function preview(x:unknown):SummaryPreview{
    const p=obj(x),r=route(p.route),s=obj(p.summary),expiry=date(p.expiresAt),generation=date(s.generatedAt);
    if(Date.parse(expiry)<=clock()||Date.parse(expiry)>Date.parse(r.expiresAt)||Date.parse(generation)>Date.parse(expiry)||s.patientName!==r.label||s.maskedRef!==r.maskedRef)return invalid();
    const sections=list(s.sections,x=>{
      const v=obj(x),meta=summarySections.find(([key,title])=>key===v.key&&title===v.title);if(!meta)return invalid();
      return {key:meta[0],title:meta[1],entries:list(v.entries,x=>{const e=obj(x),source=str(e.source);if(!Object.values(sourceLabels).some(v=>v===source))return invalid();return{text:str(e.text),source,recordTitle:str(e.recordTitle),date:date(e.date)};})};
    });
    if(sections.length!==summarySections.length||sections.some((v,i)=>v.key!==summarySections[i]?.[0]))return invalid();
    return {previewId:str(p.previewId),expiresAt:expiry,route:r,summary:{patientName:r.label,maskedRef:r.maskedRef,generatedAt:generation,sections}};
  }
  return {
    async chart(){
      const v=await call("c_get_patient_chart",scope),r=route(v.route),records=list(v.records,record);
      if(new Set(records.map(r=>r.id)).size!==records.length)return invalid();
      return {route:r,records,severeAllergy:null};
    },
    async loadRecordDetail(record_id:string):Promise<RecordDetail>{
      const v=await call("c_get_record_detail",{...scope,record_id}),r=record(v.record);
      if(r.id!==record_id)return invalid();
      const facts=list(v.facts,x=>{const f=obj(x),section=summarySections.find(([key])=>key===f.section)?.[0];if(!section||typeof f.text!=="string")return invalid();return {section,text:f.text};});
      return {record:r,facts};
    },
    async prepare(){return preview(await call("c_prepare_medical_summary",scope));},
    async authorizeDownload(preview_id:string){const p=preview(await call("c_authorize_medical_summary_download",{preview_id}));return p.previewId===preview_id?p:invalid();}
  };
}
