import { authorizedDetail, remainingSeconds, summarySections, visibleRecords } from "./clinical.ts";
import type { CareRoute, RecordDetail, RecordFact, SharedRecord } from "./clinical.ts";
import { sourceLabels } from "./medical-summary.ts";

export type AuthorizedDetailLoader = (id:string)=>Promise<RecordDetail>;
export type CurrentScope = ()=>boolean;
export const maxAiRecords=100;
const maxFacts=1000;
export function appointmentAiAllowed(route:CareRoute,workplaceId:string,now=Date.now()){
  return route.accessType==="appointment" && remainingSeconds(route,workplaceId,now)>0;
}
const recordKey=(r:SharedRecord)=>[r.id,r.patientId,r.sessionId,r.title,r.date,r.kind,r.source,r.visibility,r.status,r.reviewed===true,r.bodyRegion??null];
export function doctorAiScopeKey(route:CareRoute,workplaceId:string,records:readonly SharedRecord[]){
  return JSON.stringify([route.id,route.patientId,route.workplaceId,workplaceId,route.accessType,route.active,route.expiresAt,route.label,route.maskedRef,records.map(recordKey)]);
}
export const aiUnavailable="Current authorized records could not be confirmed. Refresh the patient chart and try again.";
export function assertAiScope(route:CareRoute,workplaceId:string,records:readonly SharedRecord[],now:number,current:CurrentScope=()=>true){
  if(!current()||!appointmentAiAllowed(route,workplaceId,now)||records.length>maxAiRecords||
    visibleRecords(records,route,workplaceId,now).length!==records.length||
    new Set(records.map(r=>r.id)).size!==records.length||
    records.some(r=>!r.id||!r.title||!Number.isFinite(Date.parse(r.date))||!Object.hasOwn(sourceLabels,r.source)||
      !["consultation","diagnosis","prescription","lab","imaging","upload"].includes(r.kind)))throw Error(aiUnavailable);
}
export function checkAiDetails(records:readonly SharedRecord[],details:readonly RecordDetail[],route:CareRoute,workplaceId:string,now:number){
  assertAiScope(route,workplaceId,records,now);
  if(!Array.isArray(details)||details.length!==records.length)throw Error(aiUnavailable);
  let total=0;
  for(const record of records){
    const matched=details.filter(d=>d?.record?.id===record.id);
    if(matched.length!==1)throw Error(aiUnavailable);
    const detail=matched[0]!;
    if(!authorizedDetail(detail,record,route,workplaceId,now)||JSON.stringify(recordKey(detail.record))!==JSON.stringify(recordKey(record))||
      !Array.isArray(detail.facts)||detail.facts.some((f:RecordFact)=>!f||!summarySections.some(([k])=>k===f.section)||typeof f.text!=="string"||f.text.length>20000))throw Error(aiUnavailable);
    total+=detail.facts.length;
    if(total>maxFacts)throw Error(aiUnavailable);
  }
}
export function detailFingerprint(records:readonly SharedRecord[],details:readonly RecordDetail[]){
  return JSON.stringify(records.map(r=>[recordKey(r),details.find(d=>d.record.id===r.id)?.facts.map(f=>[f.section,f.text])]));
}
export async function readAiDetails(route:CareRoute,workplaceId:string,records:readonly SharedRecord[],load:AuthorizedDetailLoader,current:CurrentScope,clock=Date.now){
  assertAiScope(route,workplaceId,records,clock(),current);
  const details=await Promise.all(records.map(r=>load(r.id)));
  assertAiScope(route,workplaceId,records,clock(),current);
  checkAiDetails(records,details,route,workplaceId,clock());
  return details;
}
