import { z } from "zod";
import type { CareRoute, RecordDetail, SharedRecord } from "./clinical.ts";
import { aiUnavailable, checkAiDetails, detailFingerprint, readAiDetails } from "./ai-scope.ts";
import type { AuthorizedDetailLoader, CurrentScope } from "./ai-scope.ts";
import { sourceLabels } from "./medical-summary.ts";

// Only report-supplied data. No clinical reference tables, conversions or OCR guesses.
const measurementSchema=z.object({
  testName:z.string().trim().min(1).max(200),
  value:z.union([z.number().finite(),z.string().trim().min(1).max(200)]),
  unit:z.string().trim().max(60).optional(),
  referenceLow:z.number().finite().optional(),
  referenceHigh:z.number().finite().optional(),
  referenceText:z.string().trim().max(240).optional(),
  referenceUnit:z.string().trim().max(60).optional(),
  flag:z.string().trim().max(80).optional()
}).strict();
export type LabMeasurement=z.infer<typeof measurementSchema>;
export type LabExplanation={testName:string;value:string;unit:string;referenceRange:string;classification:"below"|"within"|"above"|"not-comparable";plainLanguage:string;sourceTitle:string;sourceDate:string;sourceReference:string;flag?:string};
export const labUnavailable="Structured results are unavailable. Open the original report for its recorded values and reference ranges.";
export function parseLabMeasurements(value:unknown):LabMeasurement[]{
  const rows=z.array(measurementSchema).min(1).max(150).safeParse(value);
  if(!rows.success)throw Error(labUnavailable);
  return rows.data;
}
const decimal="[+-]?(?:\\d+(?:\\.\\d+)?|\\.\\d+)";
function numeric(v:number|string):number|undefined{
  if(typeof v==="string"&&!new RegExp("^"+decimal+"$").test(v))return;
  const n=Number(v);
  return Number.isFinite(n)?n:undefined;
}
export function classifyLabRange(value:number,low?:number,high?:number):LabExplanation["classification"]{
  if(!Number.isFinite(value)||(low===undefined&&high===undefined)||(low!==undefined&&!Number.isFinite(low))||
    (high!==undefined&&!Number.isFinite(high))||(low!==undefined&&high!==undefined&&low>high))return "not-comparable";
  if(low!==undefined&&value<low)return "below";
  if(high!==undefined&&value>high)return "above";
  return "within";
}
// Compare only a literal report interval or explicitly inclusive single bound.
// The unit must be stated in the reference text or in referenceUnit.
function comparison(m:LabMeasurement):LabExplanation["classification"]{
  const n=numeric(m.value),text=m.referenceText?.trim(),unit=m.unit?.trim();
  if(n===undefined||!text||!unit)return "not-comparable";
  const interval=text.match(new RegExp("^("+decimal+")\\s*(?:–|—|-|to)\\s*("+decimal+")(?:\\s+(.+))?$","i"));
  const single=text.match(new RegExp("^(≥|≤|>=|<=)\\s*("+decimal+")(?:\\s+(.+))?$"));
  if(!interval&&!single)return "not-comparable";
  const low=interval?numeric(interval[1]!):single?.[1]==="≥"||single?.[1]===">="?numeric(single[2]!):undefined;
  const high=interval?numeric(interval[2]!):single?.[1]==="≤"||single?.[1]==="<="?numeric(single[2]!):undefined;
  const suffix=(interval?.[3]??single?.[3])?.trim();
  if((!suffix&&!m.referenceUnit)||(suffix&&suffix!==unit)||(m.referenceUnit!==undefined&&m.referenceUnit!==unit)||
    (m.referenceLow!==undefined&&m.referenceLow!==low)||(m.referenceHigh!==undefined&&m.referenceHigh!==high))return "not-comparable";
  const result=classifyLabRange(n,low,high);
  const flag=m.flag?.toLowerCase();
  const indicated=flag&&["l","low","below"].includes(flag)?"below":flag&&["h","high","above"].includes(flag)?"above":flag&&["n","normal","within"].includes(flag)?"within":undefined;
  return indicated&&indicated!==result?"not-comparable":result;
}
export function structuredLabMeasurements(detail:RecordDetail):LabMeasurement[]{
  const items:unknown[]=[];
  for(const f of detail.facts){
    if(f.section!=="laboratory"||!/^\s*(?:\[|\{)/.test(f.text))continue;
    let parsed:unknown;
    try{parsed=JSON.parse(f.text);}catch{throw Error(labUnavailable);}
    if(Array.isArray(parsed))items.push(...parsed);else items.push(parsed);
  }
  return parseLabMeasurements(items);
}
export function explainAuthorizedReport(detail:RecordDetail,record:SharedRecord,route:CareRoute,workplaceId:string,now=Date.now()):LabExplanation[]{
  if(record.kind!=="lab")throw Error(aiUnavailable);
  checkAiDetails([record],[detail],route,workplaceId,now);
  return structuredLabMeasurements(detail).map(m=>{
    const classification=comparison(m);
    const plainLanguage=classification==="below"?"This recorded value is below the range printed on this report.":classification==="above"?"This recorded value is above the range printed on this report.":classification==="within"?"This recorded value is within the range printed on this report.":"A reliable numeric comparison is not possible from the recorded value, range, unit or lab flag. Review the original report.";
    return {testName:m.testName,value:String(m.value),unit:m.unit||"Not stated",referenceRange:m.referenceText||"Not stated",classification,plainLanguage,sourceTitle:record.title,sourceDate:record.date,sourceReference:record.title+" · "+record.date+" · "+sourceLabels[record.source],...(m.flag?{flag:m.flag}:{})};
  });
}
export async function readCheckedLabExplanation(record:SharedRecord,route:CareRoute,workplaceId:string,load:AuthorizedDetailLoader,current:CurrentScope,clock=Date.now,organize?: (rows:LabExplanation[])=>Promise<LabExplanation[]>){
  const first=await readAiDetails(route,workplaceId,[record],load,current,clock);
  const result=explainAuthorizedReport(first[0]!,record,route,workplaceId,clock());
  const organized=organize?await organize(result):result;
  const second=await readAiDetails(route,workplaceId,[record],load,current,clock);
  if(detailFingerprint([record],first)!==detailFingerprint([record],second))throw Error(aiUnavailable);
  return organized;
}
