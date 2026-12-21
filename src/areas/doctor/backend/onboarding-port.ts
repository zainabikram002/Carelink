import type { ClinicApplication, DoctorProfile, DoctorRegistrationInput, HospitalChoice, RegistrationReceipt } from "../onboarding.ts";
import type { RpcTransport } from "../../booking/backend/rpc.ts";

// A's public registration workflow supplies this function. It handles Auth,
// proof of account ownership, private picture ingestion and the C RPC server-side.
// Passwords and File objects NEVER appear in a direct PostgREST RPC payload.
export type RegisterDoctor = (input:DoctorRegistrationInput)=>Promise<RegistrationReceipt>;
export type DoctorProfilePort={
  getProfile():Promise<DoctorProfile>;
  listHospitals():Promise<HospitalChoice[]>;
  submitAffiliation(hospitalId:string,department:string):Promise<void>;
  respondAffiliation(id:string,info:string):Promise<void>;
  withdraw(kind:"affiliation"|"clinic",id:string):Promise<void>;
  acceptInvite(id:string):Promise<void>;
  submitClinic(payload:ClinicApplication):Promise<void>;
};
export class ProfileRequestError extends Error {}
export function createDoctorProfilePort(reads:Pick<DoctorProfilePort,"getProfile"|"listHospitals">,rpc:RpcTransport):DoctorProfilePort {
  async function call(name:string,args:Record<string,unknown>){
    let result:Awaited<ReturnType<RpcTransport>>;
    try{result=await rpc(name,args);}catch{throw new ProfileRequestError("Could not confirm the request. Review its status before retrying.");}
    const {error}=result;
    if(error){
      if(error.message==="DUPLICATE_ACTIVE_REQUEST")throw new ProfileRequestError("An active request already exists for this workplace.");
      if(error.message==="INVALID_TRANSITION")throw new ProfileRequestError("The request status has changed. Refresh before trying again.");
      if(error.message==="FORBIDDEN")throw new ProfileRequestError("This action is not available for your account.");
      throw new ProfileRequestError("Could not confirm the request. Review its status before retrying.");
    }
  }
  return {
    getProfile:()=>reads.getProfile(),listHospitals:()=>reads.listHospitals(),
    submitAffiliation:(hospitalId,department)=>call("submit_affiliation_request",{hospital_id:hospitalId,info:{department:department.trim()}}),
    respondAffiliation:(id,info)=>call("respond_affiliation_info",{id,info:{message:info.trim()}}),
    withdraw:(kind,id)=>call("withdraw_request",{kind,id}),
    acceptInvite:id=>call("accept_hospital_invite",{id}),
    submitClinic:payload=>call("submit_clinic_application",{payload:{name:payload.name.trim(),address:payload.address.trim(),phone:payload.phone.trim()}})
  };
}
