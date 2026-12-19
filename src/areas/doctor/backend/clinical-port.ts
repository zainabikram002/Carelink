import type { RpcTransport } from "../../booking/backend/rpc.ts";
import type { ClinicalContext, ConsultationDraft, DiagnosisDraft, Medication, PrescriptionDraft, SafetyWarning } from "../clinical-actions.ts";

export interface ClinicalPort{
  consultation(patientId:string,draft:ConsultationDraft,context:ClinicalContext):Promise<void>;
  diagnosis(patientId:string,draft:DiagnosisDraft,context:ClinicalContext):Promise<void>;
  checkPrescription(patientId:string,drug:string,dose:string):Promise<SafetyWarning[]>;
  prescribe(patientId:string,draft:PrescriptionDraft,overrideReason:string):Promise<void>;
  listActive(patientId:string):Promise<Medication[]>;
  stop(id:string,reason:string):Promise<void>;
  review(recordId:string,remarks:string):Promise<void>;
}
export class ClinicalRequestError extends Error {
  code:string;
  constructor(code:string,message:string){super(message);this.code=code;}
}
const errors:Record<string,string>={
  FORBIDDEN:"Access unavailable. Refresh your current patient session.",
  NOT_VERIFIED:"Your professional privileges are unavailable.",
  VALIDATION_FAILED:"Check the required details and try again.",
  INVALID_TRANSITION:"The record status has changed. Refresh before retrying.",
  OVERRIDE_REQUIRED:"Review the current fictional warning and enter a reason of at least 15 characters.",
  DEMO_ONLY:"The prescription checker is restricted to fictional sample patients."
};
function object(x:unknown):Record<string,unknown>{
  if(!x||typeof x!=="object"||Array.isArray(x))throw new Error("Invalid clinical response.");
  return x as Record<string,unknown>;
}
function string(x:unknown){if(typeof x!=="string")throw new Error("Invalid clinical response.");return x;}
function array<T>(raw:unknown,parse:(x:unknown)=>T){if(!Array.isArray(raw))throw new Error("Invalid clinical response.");return raw.map(parse);}
function warning(x:unknown):SafetyWarning{
  const w=object(x),severity=w.severity;
  if(severity!=="severe"&&severity!=="warning")throw new Error("Invalid safety response.");
  return {code:string(w.code),severity,message:string(w.message)};
}
function medication(x:unknown):Medication{
  const m=object(x);
  if(m.status!=="active"||typeof m.canStop!=="boolean")throw new Error("Invalid medication response.");
  return{id:string(m.id),drug:string(m.drug),strength:string(m.strength),dose:string(m.dose),route:string(m.route),frequency:string(m.frequency),status:"active",canStop:m.canStop};
}
export function createClinicalPort(rpc:RpcTransport):ClinicalPort{
  async function call(name:string,args:Record<string,unknown>){
    let response:Awaited<ReturnType<RpcTransport>>;
    try{response=await rpc(name,args);}catch{throw new ClinicalRequestError("UNKNOWN","Request could not be confirmed. Refresh your chart before retrying.");}
    if(response.error){
      const code=response.error.message??"";
      throw new ClinicalRequestError(Object.hasOwn(errors,code)?code:"UNKNOWN",(Object.hasOwn(errors,code) ? errors[code] : undefined) ?? "Request could not be confirmed. Refresh your chart before retrying.");
    }
    return response.data;
  }
  async function write(name:string,args:Record<string,unknown>){
    const result=object(await call(name,args));
    const id=result.id??result.recordId;
    if(typeof id!=="string"||!id.trim())throw new ClinicalRequestError("UNKNOWN","Save could not be confirmed. Refresh the chart.");
  }
  return{
    async consultation(patient_id,payload,ctx){await write("create_medical_record",{patient_id,type:"consultation",payload,ctx});},
    async diagnosis(patient_id,payload,ctx){await write("create_medical_record",{patient_id,type:"diagnosis",payload,ctx});},
    async checkPrescription(patient_id,drug,dose){return array(await call("check_prescription_safety",{patient_id,drug,dose}),warning);},
    async prescribe(patient_id,payload,overrideReason){await write("create_prescription",{patient_id,payload,override_reason:overrideReason.trim()||null});},
    async listActive(patient_id){return array(await call("get_active_medications",{patient_id}),medication);},
    async stop(id,reason){await write("stop_prescription",{id,reason:reason.trim()});},
    async review(record_id,remarks){await write("create_report_review",{record_id,remarks:remarks.trim()});}
  };
}
