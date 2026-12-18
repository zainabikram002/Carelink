import type { Actor, Provider, Slot } from "../contracts.ts";
// Temporary local IDs. Reconcile with the core team's seed before merge.
export const ids = {
  amina: "00000000-0000-4000-8000-000000000042",
  otherPatient: "00000000-0000-4000-8000-000000000043",
  samira: "00000000-0000-4000-8000-000000000101",
  pendingDoctor: "00000000-0000-4000-8000-000000000102",
  otherDoctor: "00000000-0000-4000-8000-000000000103",
  cityGeneral: "00000000-0000-4000-8000-000000000201",
  central: "00000000-0000-4000-8000-000000000202",
  westEnd: "00000000-0000-4000-8000-000000000203"
};
export const actors = {
  patient: { role:"patient", patientId:ids.amina },
  anotherPatient: { role:"patient", patientId:ids.otherPatient },
  doctor: { role:"doctor", doctorId:ids.samira, locationId:ids.cityGeneral, approved:true },
  hospital: { role:"hospital_admin", hospitalId:ids.cityGeneral },
  otherHospital: { role:"hospital_admin", hospitalId:ids.central },
  clinicDoctor: { role:"doctor", doctorId:ids.otherDoctor, locationId:ids.westEnd, approved:true }
} satisfies Record<string, Actor>;
export function bookingSeed(now: Date) {
  const providers: Provider[] = [
    { doctorId:ids.samira, name:"Dr. Samira Khan", specialty:"Orthopaedics", location:{ kind:"hospital", id:ids.cityGeneral, name:"City General" }, approved:true, active:true },
    { doctorId:ids.samira, name:"Dr. Samira Khan", specialty:"Orthopaedics", location:{ kind:"hospital", id:ids.central, name:"Central Hospital" }, approved:true, active:true },
    { doctorId:ids.pendingDoctor, name:"Dr. Sample Pending", specialty:"General practice", location:{ kind:"hospital", id:ids.cityGeneral, name:"City General" }, approved:false, active:true },
    { doctorId:ids.otherDoctor, name:"Dr. Sample Clinic", specialty:"General practice", location:{ kind:"clinic", id:ids.westEnd, name:"West End Clinic" }, approved:true, active:true },
  ];
  const slots: Slot[] = Array.from({length:7},(_,i)=>{
    const start = new Date(now.getTime()+i*86400000+3*3600000);
    return { id:"00000000-0000-4000-8000-"+String(301+i).padStart(12,"0"), doctorId:ids.samira, locationId:ids.cityGeneral, startsAt:start.toISOString(), endsAt:new Date(start.getTime()+30*60000).toISOString() };
  });
  return { providers, slots };
}
