import { professionalRegistrationErrors, receiptIsPending } from "../onboarding.ts";
import type { ClinicApplication, DoctorProfile, DoctorProfessionalRegistrationInput, DoctorRegistrationInput, HospitalChoice, RegistrationReceipt } from "../onboarding.ts";
import type { RpcTransport } from "../../booking/backend/rpc.ts";

// A's public registration workflow supplies this function. It handles Auth,
// proof of account ownership, private evidence ingestion and the C RPC server-side.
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


export type DoctorEvidenceInput = Pick<DoctorRegistrationInput, "registrationNumber"|"fullName"|"phone"|"qualification"|"specialty"|"verificationConsent"|"workplace"|"documents"> & {
  yearsExperience:number;
  hospitalId?:string;
  department?:string;
};

type EnrollmentPayload = Pick<DoctorRegistrationInput, "qualification"|"specialty"|"verificationConsent"|"workplace"> & {
  enrollmentId:string;
  yearsExperience:number;
  hospitalId?:string;
  department?:string;
};

export interface EnrollmentService {
  // Confirmed Auth is an A-owned prerequisite. Evidence staging never receives credentials.
  stage(input:DoctorEvidenceInput):Promise<{enrollmentId:string}>;
  // A's trusted endpoint binds the grant to the verified owner before invoking C.
  complete(payload:EnrollmentPayload):Promise<RegistrationReceipt>;
}

function enrollmentRegistration(service:EnrollmentService, checkIdentity?:()=>Promise<void>):(input:DoctorProfessionalRegistrationInput & {phone:string})=>Promise<RegistrationReceipt> {
  return async input=>{
    const {workplace,qualification,specialty,yearsExperience,verificationConsent}=input;
    if(verificationConsent!==true || !input.registrationNumber.trim() || !input.fullName.trim() ||
       !qualification.trim() || !specialty.trim() || !/^\d{1,3}$/.test(yearsExperience) || Number(yearsExperience)>80 ||
       (workplace!=="hospital" && workplace!=="independent") ||
       (workplace==="hospital" && (!input.hospitalId.trim() || !input.department.trim())) ||
       !input.documents.photo || !input.documents.licence || !input.documents.degree)
      throw new Error("VALIDATION_FAILED");
    // Construct a new allow-listed payload: neither email nor password crosses this boundary.
    // A derives confirmed identity from Auth; the server validates file bytes and approval.
    const professional = {
      qualification:qualification.trim(), specialty:specialty.trim(),
      yearsExperience:Number(yearsExperience), verificationConsent, workplace,
      ...(workplace==="hospital"?{hospitalId:input.hospitalId,department:input.department.trim()}:{})
    };
    if(checkIdentity)await checkIdentity();
    const {enrollmentId}=await service.stage({
      ...professional, registrationNumber:input.registrationNumber.trim().toUpperCase(),
      fullName:input.fullName.trim(), phone:input.phone.trim(),
      documents:{photo:input.documents.photo,licence:input.documents.licence,degree:input.documents.degree}
    });
    if(!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(enrollmentId))
      throw new Error("REGISTRATION_NOT_CONFIRMED");
    if(checkIdentity)await checkIdentity();
    const result=await service.complete({
      enrollmentId, ...professional
    });
    if(checkIdentity)await checkIdentity();
    if(!receiptIsPending(result,workplace)) throw new Error("REGISTRATION_NOT_CONFIRMED");
    return {licenceStatus:result.licenceStatus,affiliationStatus:result.affiliationStatus};
  };
}

// Legacy mock form adapter. Live enrollment uses the confirmed-identity continuation.
export function createDoctorRegistration(service:EnrollmentService):RegisterDoctor {
  return enrollmentRegistration(service);
}

// A must derive these values from a freshly confirmed Auth identity and its
// login context. No token, password or client-supplied identity proof is accepted.
// This is a frontend stale-context guard, not a replacement for server authorization.
export type ConfirmedDoctorIdentity = Readonly<{ userId:string; loginId:string; email:string; phone:string }>;
export type RegisterConfirmedDoctor = (input:DoctorProfessionalRegistrationInput)=>Promise<RegistrationReceipt>;
export function validConfirmedDoctorIdentity(identity:ConfirmedDoctorIdentity){
  return /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(identity.userId) &&
    typeof identity.loginId==="string" && !!identity.loginId.trim() &&
    typeof identity.email==="string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identity.email) && identity.email.length<=254 &&
    /^\+[1-9]\d{7,14}$/.test(identity.phone);
}
export function createConfirmedDoctorRegistration(service:EnrollmentService,
  expected:ConfirmedDoctorIdentity, getConfirmedIdentity:()=>Promise<ConfirmedDoctorIdentity|null>, hospitals:HospitalChoice[]):RegisterConfirmedDoctor {
  const identity={...expected};
  const directory=hospitals.map(h=>({...h}));
  async function checkIdentity(){
    const current=await getConfirmedIdentity();
    if(!validConfirmedDoctorIdentity(identity)||!current||!validConfirmedDoctorIdentity(current)||
      current.userId!==identity.userId||current.loginId!==identity.loginId||
      current.email!==identity.email||current.phone!==identity.phone)throw new Error("REGISTRATION_CONTEXT_CHANGED");
  }
  const register=enrollmentRegistration(service,checkIdentity);
  return async input=>{
    // The read-only verified phone is injected, not taken from form data.
    const full={...input,email:identity.email,phone:identity.phone};
    // This verified directory snapshot is for input validation only; A rechecks eligibility server-side.
    if(professionalRegistrationErrors(full,input.documents,input.verificationConsent,directory).length)
      throw new Error("VALIDATION_FAILED");
    return register(full);
  };
}
