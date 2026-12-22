import * as React from "react";
import { FlaskConical, ShieldCheck } from "lucide-react";
import type { CareRoute, SharedRecord } from "../clinical.ts";
import type { AuthorizedDetailLoader } from "../ai-scope.ts";
import { appointmentAiAllowed, doctorAiScopeKey } from "../ai-scope.ts";
import { readCheckedLabExplanation } from "../lab-explanation.ts";
import type { LabExplanation } from "../lab-explanation.ts";
import { hostedAiAvailable, organizeHostedReferences } from "../../ai-insights/hosted-client";
import { labSection, ordered, organizeReferences, organizationLabel, type OrganizationSource } from "../../ai-insights/client";

const styles={
  below:["Below range","bg-amber-50 text-amber-900"],
  above:["Above range","bg-amber-50 text-amber-900"],
  within:["Within report range","bg-[#E1F1ED] text-[#176458]"],
  "not-comparable":["Cannot determine","bg-slate-100 text-slate-700"]
} as const;
type Props={record:SharedRecord;route:CareRoute;workplaceId:string;load:AuthorizedDetailLoader;mode?:"mock"|"supabase"};
export function DoctorLabExplanation(props:Props){
  return <Explanation key={doctorAiScopeKey(props.route,props.workplaceId,[props.record])+":"+props.mode} {...props}/>;
}
function Explanation({record,route,workplaceId,load,mode="supabase"}:Props){
  const [rows,setRows]=React.useState<LabExplanation[]>();
  const [organization,setOrganization]=React.useState<OrganizationSource>("mock");
  const [busy,setBusy]=React.useState(false);
  const [failed,setFailed]=React.useState(false);
  const active=React.useRef(false),lock=React.useRef(false);
  React.useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
  const hosted=mode==="supabase"&&hostedAiAvailable();
  const allowed=((import.meta.env.DEV&&mode==="mock")||hosted)&&record.kind==="lab"&&appointmentAiAllowed(route,workplaceId);
  async function explain(){
    if(!allowed||lock.current)return;
    lock.current=true;setBusy(true);setFailed(false);setRows(undefined);
    try{
      let source:OrganizationSource="mock";
      const result=await readCheckedLabExplanation(record,route,workplaceId,load,()=>active.current,Date.now,async rows=>{
        const plan=await (hosted?organizeHostedReferences:organizeReferences)("doctor_lab_explanation",rows.map(row=>labSection(row.testName)));
        source=plan.generatedBy;
        return ordered(rows,plan);
      });
      if(active.current&&appointmentAiAllowed(route,workplaceId)){setOrganization(source);setRows(result);}
    }catch{if(active.current)setFailed(true);}
    finally{lock.current=false;if(active.current)setBusy(false);}
  }
  if(!allowed)return null;
  return <div className="space-y-3">
    <button type="button" className="inline-flex items-center gap-2 rounded-lg border border-[#CFE3E1] bg-[#EFF8F7] px-3 py-2 text-sm font-semibold text-[#176458] hover:bg-[#DDF1EF] disabled:opacity-50" disabled={busy} onClick={()=>void explain()}><FlaskConical size={17}/>{busy?"Checking recorded results…":rows?"Refresh explanation":"Explain This Report"}</button>
    {failed&&<p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Structured results or current access could not be confirmed. Refresh the chart and open the original report if authorized.</p>}
    {rows&&<section className="space-y-3 rounded-2xl border border-[#CFE3E1] bg-[#F1F8F7] p-4" aria-label="Report explanation">
      <div className="flex flex-wrap justify-between gap-2"><div><h3 className="font-bold">Results in everyday language</h3><p className="text-xs text-[#526679]">Only this report's recorded values and reference ranges.</p></div><button type="button" className="text-xs font-semibold underline" onClick={()=>setRows(undefined)}>Close explanation</button></div>
      {rows.map((row,i)=><article key={i} className="min-w-0 space-y-3 rounded-xl border border-[#D5E1EB] bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="font-bold break-words">{row.testName}</h4><span className={"rounded-full px-2.5 py-1 text-xs font-semibold "+styles[row.classification][1]}>{styles[row.classification][0]}</span></div>
        <dl className="grid gap-3 sm:grid-cols-2"><div className="rounded-lg bg-[#F1F5F9] p-3"><dt className="text-xs text-[#526679]">Recorded value</dt><dd className="mt-1 break-words text-lg font-bold">{row.value} <span className="text-sm font-medium">{row.unit}</span></dd></div><div className="rounded-lg bg-[#F1F5F9] p-3"><dt className="text-xs text-[#526679]">Report reference range</dt><dd className="mt-1 break-words font-semibold">{row.referenceRange}</dd></div></dl>
        {row.flag&&<p className="text-xs text-[#526679]">Laboratory's recorded flag: {row.flag}</p>}
        <p className="text-sm">{row.plainLanguage}</p><p className="break-words text-xs text-[#526679]">Source: {row.sourceReference}</p>
      </article>)}
      <p className="flex items-start gap-2 text-xs text-[#526679]"><ShieldCheck size={16} className="shrink-0"/>A report range comparison is not a diagnosis. {organizationLabel(organization)}</p>
    </section>}
  </div>;
}
