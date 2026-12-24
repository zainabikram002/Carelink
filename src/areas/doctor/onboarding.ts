// C-local DTO proposals. A owns authentication and credential verification;
// D owns affiliation/application transitions. Adapt to shared types before merge.
export type HospitalChoice = { id: string; name: string };
export type DocumentMeta = { name: string; type: string; size: number };
export type RegistrationFields = {
  registrationNumber:string; fullName:string; email:string; phone:string; qualification:string;
  specialty:string; yearsExperience:string; workplace:"hospital"|"independent";
  hospitalId:string; department:string;
};
export type RegistrationDocuments = { photo:File; licence:File; degree:File };
export type DoctorRegistrationInput = RegistrationFields & {
  password:string; verificationConsent:true; documents:RegistrationDocuments;
};
export type DoctorProfessionalRegistrationInput = Omit<DoctorRegistrationInput,"email"|"phone"|"password">;
export type RegistrationReceipt = {
  licenceStatus:"pending"; affiliationStatus:"pending"|"not_requested";
};
export type LicenceStatus="pending"|"approved"|"rejected"|"info_requested"|"suspended";
export type WorkplaceStatus = "pending"|"approved"|"rejected"|"info_requested"|"withdrawn"|"suspended"|"ended";
export type WorkplaceRequest = {
  id:string; kind:"affiliation"|"clinic"; locationName:string; status:WorkplaceStatus;
  workplaceId?:string;
  requestedBy?:"doctor"|"hospital"; inviteAccepted?:boolean; note?:string;
};
export type DoctorProfile = {
  fullName:string; email:string; phone:string|null; registrationNumber?:string; qualification:string|null;
  specialty:string|null; yearsExperience:number|null;
  licenceStatus:LicenceStatus|null; accountActive:boolean; requests:WorkplaceRequest[];
};
export type ClinicApplication = { name:string; address:string; phone:string };
export const MAX_DOCUMENT_BYTES=3_500_000;
export function acceptablePhoto(file:DocumentMeta|null|undefined) {
  return !!file && file.size>0 && file.size<=MAX_DOCUMENT_BYTES &&
    ["image/jpeg","image/png"].includes(file.type);
}
export function professionalRegistrationErrors(fields:RegistrationFields, documents:Partial<Record<keyof RegistrationDocuments,DocumentMeta>>, consent:boolean, hospitals:HospitalChoice[], requirePhone=true): string[] {
  const errors:string[]=[];
  for(const [value,label,max] of [[fields.fullName,"Full name",150],[fields.qualification,"Qualification",150],[fields.specialty,"Specialty",100]] as const){
    if(!value.trim()||value.trim().length>max)errors.push(label+" is required and must be within "+max+" characters.");
  }
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields.email.trim())||fields.email.length>254) errors.push("Enter a valid professional email.");
  if(requirePhone&&(!/^\+?[0-9 ()-]{7,24}$/.test(fields.phone.trim())||fields.phone.replace(/\D/g,"").length<7))errors.push("Enter a valid phone number.");
  if(!/^\d{1,3}$/.test(fields.yearsExperience)||Number(fields.yearsExperience)>80)errors.push("Enter years of experience from 0 to 80.");
  if(fields.workplace!=="hospital"&&fields.workplace!=="independent")errors.push("Choose a workplace type.");
  if(fields.workplace==="hospital"&&(!hospitals.some(h=>h.id===fields.hospitalId)||!fields.department.trim()||fields.department.length>120))errors.push("Choose a hospital and enter its department.");
  if(!/^[A-Z0-9][A-Z0-9/-]{0,63}$/i.test(fields.registrationNumber.trim())) errors.push("Enter your professional registration number.");
  for(const key of ["licence","degree"] as const){
    const file=documents[key];
    if(!file || !(acceptablePhoto(file) || (file.type==="application/pdf" && file.size>0 && file.size<=MAX_DOCUMENT_BYTES)))
      errors.push("Upload "+key+" evidence (PDF, JPG or PNG up to 3.5 MB).");
  }
  if(!acceptablePhoto(documents.photo))errors.push("Upload a professional photo (JPG or PNG; up to 3.5 MB).");
  if(!consent)errors.push("Confirm the details are accurate and agree to verification.");
  return errors;
}
export function registrationErrors(fields:RegistrationFields, documents:Partial<Record<keyof RegistrationDocuments,DocumentMeta>>, password:string, confirmation:string, consent:boolean, hospitals:HospitalChoice[]): string[] {
  const errors=professionalRegistrationErrors(fields,documents,consent,hospitals);
  if(password.length<8||password!==confirmation)errors.push("Use at least 8 characters and match the confirmation.");
  return errors;
}
export function receiptIsPending(receipt:RegistrationReceipt, workplace:RegistrationFields["workplace"]){
  return receipt.licenceStatus==="pending"&&receipt.affiliationStatus===(workplace==="hospital"?"pending":"not_requested");
}
export function requestActions(r:WorkplaceRequest){
  // UI display only; D remains the authority.
  return {
    respond:r.kind==="affiliation"&&r.status==="info_requested",
    withdraw:r.status==="pending"||r.status==="info_requested",
    accept:r.kind==="affiliation"&&r.status==="pending"&&r.requestedBy==="hospital"&&r.inviteAccepted===false
  };
}
export function validClinic(c:ClinicApplication){
  return !!c.name.trim()&&c.name.length<=150&&!!c.address.trim()&&c.address.length<=500&&
    /^\+?[0-9 ()-]{7,24}$/.test(c.phone.trim())&&c.phone.replace(/\D/g,"").length>=7;
}

/** Show the clinic section only for a current server-confirmed clinic request/site.
 * A pending application is not an approval or active workplace. */
export function hasClinicRegistration(requests:readonly WorkplaceRequest[]){
  return requests.some(r=>r.kind==="clinic"&&["pending","info_requested","approved","suspended"].includes(r.status));
}


// Display filter only: the server still decides whether an affiliation can be requested.
export function eligibleAffiliationHospitals(hospitals:readonly HospitalChoice[],requests:readonly WorkplaceRequest[]){
  return hospitals.filter(h=>!requests.some(r=>r.kind==="affiliation"&&
    (r.workplaceId?r.workplaceId===h.id:r.locationName.trim().toLowerCase()===h.name.trim().toLowerCase())&&
    ["pending","info_requested","approved","suspended"].includes(r.status)));
}
