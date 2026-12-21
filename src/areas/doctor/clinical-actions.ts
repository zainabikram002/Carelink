import type { CareRoute } from "./clinical.ts";
export type ConsultationDraft={date:string;chiefComplaint:string;findings:string;examination:string;assessment:string;plan:string};
export type DiagnosisDraft={date:string;name:string;icd10:string;description:string;consultationId:string;bodyRegion:string;remarks:string};
export type PrescriptionDraft={drug:string;strength:string;dose:string;route:string;frequency:string;duration:string;instructions:string;startDate:string};
export type DemoDrug={key:string;label:string};
export type SafetyWarning={code:string;severity:"severe"|"warning";message:string};
export type Medication={id:string;drug:string;strength:string;dose:string;route:string;frequency:string;status:"active";canStop:boolean};
export type ClinicalContext={sessionId:string;workplaceId:string};
export const contextOf=(r:CareRoute):ClinicalContext=>({sessionId:r.id,workplaceId:r.workplaceId});
export function goodDate(v:string){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(v))return false;
  const d=new Date(v+"T00:00:00Z");
  return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===v;
}
const validText=(s:string,max:number,required=true)=>(!required||!!s.trim())&&s.trim().length<=max;
export function validConsultation(d:ConsultationDraft){
  return goodDate(d.date)&&[d.chiefComplaint,d.findings,d.examination,d.assessment,d.plan].every(v=>validText(v,2000));
}
export function validDiagnosis(d:DiagnosisDraft,consultations:string[],codes:string[]){
  return goodDate(d.date)&&validText(d.name,200)&&validText(d.description,2000)&&
    (!d.icd10||codes.includes(d.icd10))&&(!d.consultationId||consultations.includes(d.consultationId))&&
    validText(d.bodyRegion,100,false)&&validText(d.remarks,2000,false);
}
export function validPrescription(d:PrescriptionDraft,formulary:DemoDrug[]){
  return formulary.some(x=>x.key===d.drug)&&goodDate(d.startDate)&&
    [d.strength,d.dose,d.route,d.frequency,d.duration].every(v=>validText(v,100))&&validText(d.instructions,2000,false);
}
export function canSubmitPrescription(warnings:SafetyWarning[]|undefined,checkedDraft:PrescriptionDraft|undefined,draft:PrescriptionDraft,override:string){
  return !!warnings&&!!checkedDraft&&JSON.stringify(checkedDraft)===JSON.stringify(draft)&&
    (!warnings.some(w=>w.severity==="severe")||validText(override,1000)&&override.trim().length>=15);
}
export function validStopReason(s:string){return validText(s,1000);}
