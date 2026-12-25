import { emergencyFormErrors } from "./workflows.ts";
export type Candidate={patientRef:string;maskedRef:string};
export type EmergencyCategory="unconscious"|"critical_trauma"|"cannot_communicate"|"other";
export type EmergencyDeclaration={patientRef:string;category:EmergencyCategory;reason:string;acknowledged:true};
export type EmergencySummary={
  bloodGroup:string|null; allergies:string[]; chronicConditions:string[]; currentMedications:string[];
  implants:string[]; organDonor:string|null; emergencyContact:string|null; recentSharedDiagnoses:string[];
};
export type EmergencyRecord={id:string;title:string;date:string;visibility:"shared"|"private";category:string};
export type EmergencyOpenView={
  status:"active";sessionId:string;patientRef:string;maskedRef:string;workplaceId:string;
  expiresAt:string;level:"summary"|"shared"|"private";privateCategory?:string;
  summary:EmergencySummary;records:EmergencyRecord[];
};
export type EmergencyClosedView={status:"closed";sessionId:string;eventId:string;maskedRef:string;workplaceId:string;noteStatus:"required"|"submitted"|"overdue";noteDueAt:string};
export type EmergencyView=EmergencyOpenView|EmergencyClosedView;
export function validDeclaration(candidate:Candidate|undefined,confirmed:boolean,category:string,reason:string,ack:boolean){
  return !!candidate?.patientRef&&!!candidate.maskedRef&&confirmed&&reason.trim().length<=1000&&emergencyFormErrors(category,reason,ack).length===0;
}
export function validJustification(reason:string){return reason.trim().length>=20&&reason.trim().length<=1000;}
export function emergencySeconds(v:EmergencyOpenView,expected:{sessionId:string;patientRef:string;workplaceId:string},now:number){
  const end=Date.parse(v.expiresAt);
  if(v.sessionId!==expected.sessionId||v.patientRef!==expected.patientRef||v.workplaceId!==expected.workplaceId||
      !Number.isFinite(end)||!Number.isFinite(now)||end<=now||end-now>2*3600000)return 0;
  return Math.ceil((end-now)/1000);
}
export function permittedEmergencyRecords(v:EmergencyOpenView){
  if(v.level==="summary")return [];
  return v.records.filter(r=>r.visibility==="shared"||(v.level==="private"&&!!v.privateCategory&&r.visibility==="private"&&r.category===v.privateCategory));
}
export function validPrivateStep(v:EmergencyOpenView,category:string,allowedCategories:string[],reason:string){
  return v.level==="shared"&&allowedCategories.includes(category)&&validJustification(reason);
}
export function validOutcomeNote(note:string){return note.trim().length>=1&&note.trim().length<=1000;}

function record(value:unknown):Record<string,unknown>{
  if(!value||typeof value!=="object"||Array.isArray(value))throw new Error("Invalid session view.");
  return value as Record<string,unknown>;
}
function text(value:unknown):string{if(typeof value!=="string"||!value.trim())throw new Error("Invalid session view.");return value;}
function nullable(value:unknown):string|null{return value===null?null:text(value);}
function strings(value:unknown):string[]{if(!Array.isArray(value))throw new Error("Invalid session view.");return value.map(text);}
export function normalizeEmergencyView(raw:unknown):EmergencyView{
  const v=record(raw),base={sessionId:text(v.sessionId),maskedRef:text(v.maskedRef),workplaceId:text(v.workplaceId)};
  if(v.status==="closed"){
    if(v.noteStatus!=="required"&&v.noteStatus!=="submitted"&&v.noteStatus!=="overdue")throw new Error("Invalid closure.");
    const noteDueAt=text(v.noteDueAt);
    if(!Number.isFinite(Date.parse(noteDueAt)))throw new Error("Invalid closure.");
    return {...base,status:"closed",eventId:text(v.eventId),noteStatus:v.noteStatus,noteDueAt};
  }
  if(v.status!=="active"||!["summary","shared","private"].includes(String(v.level)))throw new Error("Invalid session view.");
  const level=v.level as EmergencyOpenView["level"],summary=record(v.summary);
  if(!Array.isArray(v.records))throw new Error("Invalid records.");
  const privateCategory=level==="private"?text(v.privateCategory):undefined;
  // Strip anything not within the confirmed scope; server must filter first.
  const records:EmergencyRecord[]=v.records.map(x=>{
    const r=record(x);
    if(r.visibility!=="shared"&&r.visibility!=="private")throw new Error("Invalid record.");
    return{id:text(r.id),title:text(r.title),date:text(r.date),visibility:r.visibility,category:text(r.category)};
  });
  const view:EmergencyOpenView={...base,status:"active",patientRef:text(v.patientRef),expiresAt:text(v.expiresAt),level,privateCategory,
    summary:{bloodGroup:nullable(summary.bloodGroup),allergies:strings(summary.allergies),chronicConditions:strings(summary.chronicConditions),
      currentMedications:strings(summary.currentMedications),implants:strings(summary.implants),organDonor:nullable(summary.organDonor),
      emergencyContact:nullable(summary.emergencyContact),recentSharedDiagnoses:strings(summary.recentSharedDiagnoses).slice(0,3)},records};
  return {...view,records:permittedEmergencyRecords(view)};
}

// Separate scoped response for an emergency record detail. Never a raw patient read.
export type EmergencyRecordDetail={sessionId:string;patientRef:string;workplaceId:string;record:EmergencyRecord;facts:string[]};
export function checkedEmergencyDetail(raw:unknown,view:EmergencyOpenView,recordId:string,now:number):EmergencyRecordDetail{
  const d=record(raw),scope={sessionId:view.sessionId,patientRef:view.patientRef,workplaceId:view.workplaceId};
  if(!emergencySeconds(view,scope,now)||d.sessionId!==scope.sessionId||d.patientRef!==scope.patientRef||d.workplaceId!==scope.workplaceId)throw Error("Access unavailable.");
  const expected=permittedEmergencyRecords(view).find(r=>r.id===recordId),r=record(d.record);
  if(!expected||r.id!==expected.id||r.title!==expected.title||r.date!==expected.date||r.visibility!==expected.visibility||r.category!==expected.category)throw Error("Access unavailable.");
  if(!Array.isArray(d.facts)||d.facts.length>200||d.facts.some(x=>typeof x!=="string"||x.length>10000))throw Error("Invalid record detail.");
  return {...scope,record:expected,facts:d.facts as string[]};
}

// A/B remain responsible for authorization and category filtering on the server.
// A fresh response must not renew a previously confirmed local grant deadline.
export function confirmEmergencyView(raw:unknown, expected:{sessionId:string;patientRef:string;workplaceId:string},
  now:number, deadline?:number):EmergencyView {
  const v=normalizeEmergencyView(raw);
  if(v.sessionId!==expected.sessionId||v.workplaceId!==expected.workplaceId)throw Error("Access unavailable.");
  if(v.status==="closed")return v;
  if(!emergencySeconds(v,expected,now))throw Error("Access unavailable.");
  if(deadline!==undefined){
    if(!Number.isFinite(deadline)||deadline<=now)throw Error("Access unavailable.");
    v.expiresAt=new Date(Math.min(deadline,Date.parse(v.expiresAt))).toISOString();
  }
  return v;
}

// Reject a late detail even if the first authorization read was valid.
// No ordinary appointment or fallback grant is accepted in this pathway.
export async function loadAuthorizedEmergencyDetail(view:EmergencyOpenView,recordId:string,
  getView:(id:string)=>Promise<unknown>, getDetail:(id:string,recordId:string)=>Promise<unknown>,
  clock=Date.now):Promise<{view:EmergencyOpenView;detail:EmergencyRecordDetail}>{
  const scope={sessionId:view.sessionId,patientRef:view.patientRef,workplaceId:view.workplaceId};
  if(!emergencySeconds(view,scope,clock()))throw Error("Access unavailable.");
  const first=confirmEmergencyView(await getView(scope.sessionId),scope,clock(),Date.parse(view.expiresAt));
  if(first.status!=="active"||!permittedEmergencyRecords(first).some(r=>r.id===recordId))throw Error("Access unavailable.");
  const raw=await getDetail(scope.sessionId,recordId);
  // Validate against both views, then use the currently authorized metadata.
  checkedEmergencyDetail(raw,first,recordId,clock());
  const latest=confirmEmergencyView(await getView(scope.sessionId),scope,clock(),Date.parse(first.expiresAt));
  if(latest.status!=="active")throw Error("Access unavailable.");
  return {view:latest,detail:checkedEmergencyDetail(raw,latest,recordId,clock())};
}
