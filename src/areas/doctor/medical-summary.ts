import { authorizedDetail, remainingSeconds, summarySections, visibleRecords } from "./clinical.ts";
import type { CareRoute, SharedRecord, SummarySection, SummarySnapshot } from "./clinical.ts";

export const sourceLabels = {hospital_verified:"Hospital verified",clinic_verified:"Clinic verified",lab_submitted:"Lab submitted",patient_uploaded:"Patient uploaded"} as const;
export const noInformation = "No information available.";
export type SummaryEntry = {text:string;source:string;recordTitle:string;date:string};
export type MedicalSummary = {
  patientName:string;maskedRef:string;generatedAt:string;
  sections:{key:SummarySection;title:string;entries:SummaryEntry[]}[];
};
const category:Partial<Record<SharedRecord["kind"],SummarySection>> = {
  consultation:"consultations",diagnosis:"conditions",lab:"laboratory",imaging:"laboratory",upload:"uploads"
};
// No AI or clinical inference. The content is derived solely from exact, authorized facts
// plus source-labelled record metadata. Missing fields are not guessed.
export function buildMedicalSummary(snapshot:SummarySnapshot,expected:CareRoute,workplaceId:string,now:Date):MedicalSummary {
  const route=snapshot.route;
  if(route.id!==expected.id||route.patientId!==expected.patientId||route.workplaceId!==expected.workplaceId||
    !remainingSeconds(route,workplaceId,now.getTime())||!remainingSeconds(expected,workplaceId,now.getTime())) throw Error("Access unavailable.");
  const records=visibleRecords(snapshot.records,route,workplaceId,now.getTime());
  const sections=summarySections.map(([key,title])=>({key,title,entries:[] as SummaryEntry[]}));
  const add=(key:SummarySection,text:string,r:SharedRecord)=>{
    sections.find(s=>s.key===key)!.entries.push({text,source:sourceLabels[r.source],recordTitle:r.title,date:r.date});
  };
  for(const record of records){
    const matches=snapshot.details.filter(d=>d.record.id===record.id);
    // A failed/mismatched fetch is not equivalent to an empty clinical field.
    if(matches.length!==1||!authorizedDetail(matches[0]!,record,route,workplaceId,now.getTime()))throw Error("Record access could not be confirmed.");
    const detail=matches[0]!;
    if(!Object.prototype.hasOwnProperty.call(sourceLabels,record.source))throw Error("Unknown record source.");
    if(!Array.isArray(detail.facts))throw Error("Invalid record response.");
    const seen=new Set<SummarySection>();
    for(const fact of detail.facts){
      if(!summarySections.some(([key])=>key===fact.section)||typeof fact.text!=="string")throw Error("Invalid record response.");
      if(!fact.text.trim())continue;
      seen.add(fact.section);add(fact.section,fact.text,record);
    }
    const fallback=category[record.kind];
    if(fallback&&!seen.has(fallback))add(fallback,"Record available; details: "+noInformation,record);
    // A prescription title alone cannot establish active or stopped status.
    if(record.kind==="prescription"&&!seen.has("currentMedications")&&!seen.has("previousMedications"))
      add("notes","Medication record available; current/previous status: "+noInformation,record);
  }
  return {patientName:route.label||noInformation,maskedRef:route.maskedRef||noInformation,generatedAt:now.toISOString(),sections};
}
export function summaryFingerprint(summary:MedicalSummary){
  return JSON.stringify([summary.patientName,summary.maskedRef,summary.sections]);
}
