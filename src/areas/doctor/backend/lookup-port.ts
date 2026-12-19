import type { RpcTransport } from "../../booking/backend/rpc.ts";
import type { LookupPort } from "../lookup.ts";
import { normalizeLookupRows,validLookup } from "../lookup.ts";
// Existing A RPC and A-approved read/one-use claim adapters. No parallel engine.
export function createLookupPort(rpc:RpcTransport,context:{type:"hospital"|"clinic";id:string},bridges:{list:()=>Promise<unknown>;enter:(id:string)=>Promise<unknown>}):LookupPort{
  return {
    async list(){return normalizeLookupRows(await bridges.list());},
    async request(patientRef,reason){
      if(!context.id||!validLookup(patientRef,reason))throw Error("Check the patient ID and reason.");
      const response=await rpc("request_access",{patient_ref:patientRef.trim(),type:"lookup",reason:reason.trim(),ctx:context});
      const d=response.data as {id?:unknown;status?:unknown}|null;
      if(response.error||!d||typeof d.id!=="string"||!d.id||d.status!=="pending")throw Error("The request could not be confirmed. Refresh before retrying.");
      return {id:d.id,status:"pending"};
    },
    async enter(id){
      const d=await bridges.enter(id) as {sessionId?:unknown}|null;
      if(!d||typeof d.sessionId!=="string"||!d.sessionId)throw Error("Access could not be confirmed.");
      return {sessionId:d.sessionId};
    },
  };
}
