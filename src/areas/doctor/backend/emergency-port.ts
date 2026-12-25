import type { RpcTransport } from "../../booking/backend/rpc.ts";
import type { Candidate, EmergencyDeclaration, EmergencyView } from "../emergency.ts";
import { normalizeEmergencyView } from "../emergency.ts";
export type EmergencyPort={
  matchCareLinkId(id:string,confirmedPhone:string):Promise<Candidate>;
  resolveQr(token:string):Promise<Candidate>;
  open(declaration:EmergencyDeclaration):Promise<{sessionId:string;patientRef:string}>;
  load(sessionId:string):Promise<EmergencyView>;
  recover(sessionId:string):Promise<EmergencyView>;
  expandShared(sessionId:string,reason:string):Promise<void>;
  // Shared A-owned reauthentication/approved category-specific step, not a client bypass.
  expandPrivate(sessionId:string,category:string,reason:string):Promise<void>;
  end(sessionId:string):Promise<void>;
  outcome(eventId:string,note:string):Promise<void>;
};
type EdgeTransport=(name:string,body:Record<string,unknown>)=>PromiseLike<{data:unknown;error:{message?:string;code?:string}|null}>;
type RequiredBridges=Pick<EmergencyPort,"matchCareLinkId"|"load"|"recover"|"expandPrivate"|"outcome">;
export class EmergencyRequestError extends Error {}
function safeError(e:{message?:string}|null){
  if(!e)return;
  switch(e.message){
    case "FORBIDDEN":case "NOT_VERIFIED":throw new EmergencyRequestError("Emergency access is not available in this context.");
    case "RATE_LIMITED":throw new EmergencyRequestError("The server has restricted emergency access. Contact CareLink administration.");
    case "VALIDATION_FAILED":throw new EmergencyRequestError("Check the required declaration details.");
    case "INVALID_TRANSITION":throw new EmergencyRequestError("The session status has changed. Refresh it.");
    default:throw new EmergencyRequestError("Request could not be confirmed. Check the current session before retrying.");
  }
}
function checkedCandidate(data:unknown):Candidate{
  if(!data||typeof data!=="object")throw new EmergencyRequestError("Invalid identity confirmation.");
  const d=data as Record<string,unknown>;
  if(typeof d.patientRef!=="string"||!d.patientRef.trim()||typeof d.maskedRef!=="string"||!d.maskedRef.trim())throw new EmergencyRequestError("Invalid identity confirmation.");
  return {patientRef:d.patientRef,maskedRef:d.maskedRef};
}
export function createEmergencyPort(rpc:RpcTransport,edge:EdgeTransport,bridges:RequiredBridges):EmergencyPort {
  async function call(name:string,args:Record<string,unknown>){
    let response:Awaited<ReturnType<RpcTransport>>;
    try{ response=await rpc(name,args); }catch{throw new EmergencyRequestError("Could not confirm the request. Check current access.");}
    safeError(response.error);return response.data;
  }
  return {
    matchCareLinkId:async (id,phone)=>checkedCandidate(await bridges.matchCareLinkId(id.trim(),phone.trim())),
    resolveQr:async token=>checkedCandidate(await call("resolve_health_card_token",{token:token.trim()})),
    async open(declaration){
      // Proposed Edge body shape. Align with A's approved request DTO.
      let response:Awaited<ReturnType<EdgeTransport>>;
      try{response=await edge("a-emergency-open",{patient_ref:declaration.patientRef,category:declaration.category,reason:declaration.reason.trim(),acknowledged:true});}
      catch{throw new EmergencyRequestError("Could not confirm session opening. Check existing access before retrying.");}
      safeError(response.error);
      const data=response.data as {sessionId?:unknown;patientRef?:unknown}|null;
      if(!data||typeof data.sessionId!=="string"||!data.sessionId.trim()||typeof data.patientRef!=="string"||!data.patientRef.trim())throw new EmergencyRequestError("Could not confirm session opening. Check existing access before retrying.");
      return {sessionId:data.sessionId,patientRef:data.patientRef};
    },
    load:async id=>normalizeEmergencyView(await bridges.load(id)),
    recover:async id=>normalizeEmergencyView(await bridges.recover(id)),
    async expandShared(sessionId,reason){await call("expand_emergency_access",{session_id:sessionId,level:"shared",reason:reason.trim()});},
    expandPrivate:(id,category,reason)=>bridges.expandPrivate(id,category,reason.trim()),
    async end(sessionId){await call("end_access_session",{session_id:sessionId});},
    outcome:(eventId,note)=>bridges.outcome(eventId,note.trim())
  };
}
