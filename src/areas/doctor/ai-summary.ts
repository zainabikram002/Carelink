import { z } from "zod";
import { summarySections } from "./clinical.ts";
import type { CareRoute, SharedRecord, SummarySection, SummarySnapshot } from "./clinical.ts";
import { sourceLabels } from "./medical-summary.ts";
import { aiUnavailable, assertAiScope, checkAiDetails, detailFingerprint, doctorAiScopeKey, readAiDetails } from "./ai-scope.ts";
import type { AuthorizedDetailLoader, CurrentScope } from "./ai-scope.ts";
import { explainAuthorizedReport } from "./lab-explanation.ts";

export const doctorSummaryTask="doctor_record_summary" as const;
// Proposed gateway contract: references only, no generated clinical text.
export const doctorSummarySchemaVersion="1.1" as const;
export const doctorSummaryNotice="Organized from existing records, not a diagnosis or treatment recommendation. Review the original records before making clinical decisions.";
type SourceFact={ref:string;section:SummarySection;text:string;recordId:string;recordTitle:string;date:string;source:string};
export type DoctorSummaryRequest={task:typeof doctorSummaryTask;schemaVersion:typeof doctorSummarySchemaVersion;patientId:string;sessionId:string;workplaceId:string;sourceFacts:readonly SourceFact[]};
export type DoctorSummaryTransport={generate(request:DoctorSummaryRequest):Promise<unknown>};
const sectionKeys=summarySections.map(s=>s[0]) as [SummarySection,...SummarySection[]];
const schema=z.object({task:z.literal(doctorSummaryTask),schemaVersion:z.literal(doctorSummarySchemaVersion),
  sections:z.array(z.object({key:z.enum(sectionKeys),factRefs:z.array(z.string().min(1).max(30)).min(1).max(1000)}).strict()).max(summarySections.length)}).strict();

export function prepareDoctorSummary(snapshot:SummarySnapshot,route:CareRoute,workplaceId:string,now:Date):DoctorSummaryRequest{
  const {records,details}=snapshot;
  assertAiScope(route,workplaceId,records,now.getTime());
  if(doctorAiScopeKey(snapshot.route,workplaceId,records)!==doctorAiScopeKey(route,workplaceId,records))throw Error(aiUnavailable);
  checkAiDetails(records,details,route,workplaceId,now.getTime());
  const sourceFacts:SourceFact[]=[];
  for(const record of records){
    const detail=details.find(d=>d.record.id===record.id)!;
    const add=(section:SummarySection,text:string)=>sourceFacts.push({ref:"fact-"+(sourceFacts.length+1),section,text,recordId:record.id,recordTitle:record.title,date:record.date,source:sourceLabels[record.source]});
    for(const fact of detail.facts){
      if(!fact.text.trim()||(record.kind==="lab"&&fact.section==="laboratory"&&/^\s*(?:\[|\{)/.test(fact.text)))continue;
      add(fact.section,fact.text);
    }
    if(record.kind==="lab"){
      try{
        for(const row of explainAuthorizedReport(detail,record,route,workplaceId,now.getTime())){
          add("laboratory",row.testName+": "+row.value+" ("+row.unit+"). Report range: "+row.referenceRange+". "+row.plainLanguage+(row.flag?" Recorded laboratory flag: "+row.flag+".":""));
        }
      }catch{
        add("laboratory","Report available; structured numeric comparison unavailable. Review the original report.");
      }
    }
    if(sourceFacts.length>1000)throw Error("Too many recorded facts for this overview. Review individual records.");
  }
  return {task:doctorSummaryTask,schemaVersion:doctorSummarySchemaVersion,patientId:route.patientId,sessionId:route.id,workplaceId,sourceFacts};
}
export function deterministicDoctorSummary(request:DoctorSummaryRequest){
  return {task:request.task,schemaVersion:request.schemaVersion,sections:summarySections.map(([key])=>({key,factRefs:request.sourceFacts.filter(f=>f.section===key).map(f=>f.ref)})).filter(s=>s.factRefs.length)};
}
export function validateDoctorSummary(value:unknown,request:DoctorSummaryRequest){
  const parsed=schema.safeParse(value);
  if(!parsed.success)throw Error("Summary could not be safely validated.");
  const ids=new Set<string>(),keys=new Set<SummarySection>();
  const facts=new Map(request.sourceFacts.map(f=>[f.ref,f]));
  for(const section of parsed.data.sections){
    if(keys.has(section.key))throw Error("Duplicate summary section.");
    keys.add(section.key);
    for(const ref of section.factRefs){
      const fact=facts.get(ref);
      if(!fact||fact.section!==section.key||ids.has(ref))throw Error("Unsupported summary reference.");
      ids.add(ref);
    }
  }
  if(ids.size!==facts.size)throw Error("Summary does not cover all recorded facts.");
  return summarySections.map(([key,title])=>({key,title,entries:(parsed.data.sections.find(s=>s.key===key)?.factRefs??[]).map(ref=>facts.get(ref)!)}));
}
export async function createDoctorSummary(request:DoctorSummaryRequest,transport:DoctorSummaryTransport){
  return validateDoctorSummary(await transport.generate(request),request);
}
export async function generateCheckedDoctorOverview(route:CareRoute,workplaceId:string,records:readonly SharedRecord[],load:AuthorizedDetailLoader,transport:DoctorSummaryTransport,current:CurrentScope,clock=Date.now,requireTransport=false){
  const first=await readAiDetails(route,workplaceId,records,load,current,clock);
  const request=prepareDoctorSummary({route,records,details:first},route,workplaceId,new Date(clock()));
  let fallback=false;
  let sections:ReturnType<typeof validateDoctorSummary>;
  try{sections=await createDoctorSummary(request,transport);}catch(error){
    if(requireTransport)throw error;
    fallback=true;sections=validateDoctorSummary(deterministicDoctorSummary(request),request);
  }
  const second=await readAiDetails(route,workplaceId,records,load,current,clock);
  if(detailFingerprint(records,first)!==detailFingerprint(records,second))throw Error(aiUnavailable);
  return {sections,fallback,recordCount:records.length,generatedAt:new Date(clock()).toISOString()};
}
