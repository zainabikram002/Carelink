import * as React from "react";
import { BookOpenCheck, FlaskConical, ShieldCheck, Sparkles } from "lucide-react";
import type { CareRoute, SharedRecord, RecordDetail } from "../clinical.ts";
import { generateCheckedDoctorOverview, doctorSummaryNotice } from "../ai-summary.ts";
import { doctorTransport } from "../ai-transport";
import { hostedAiAvailable, organizeHostedReferences } from "../../ai-insights/hosted-client";
import { organizationLabel, type OrganizationSource } from "../../ai-insights/client";
import { appointmentAiAllowed, aiUnavailable, doctorAiScopeKey } from "../ai-scope.ts";

type Props={route:CareRoute;workplaceId:string;records:readonly SharedRecord[];loadRecordDetail?:(id:string)=>Promise<RecordDetail>;mode?:"mock"|"supabase"};
export function DoctorAiOverview(props:Props){
  return <Overview key={doctorAiScopeKey(props.route,props.workplaceId,props.records)+":"+props.mode} {...props}/>;
}
function Overview({route,workplaceId,records,loadRecordDetail,mode="supabase"}:Props){
  const [result,setResult]=React.useState<Awaited<ReturnType<typeof generateCheckedDoctorOverview>>>();
  const [organization,setOrganization]=React.useState<OrganizationSource>("mock");
  const [busy,setBusy]=React.useState(false);
  const [failed,setFailed]=React.useState(false);
  const live=React.useRef(false),lock=React.useRef(false);
  React.useEffect(()=>{live.current=true;return()=>{live.current=false;};},[]);
  const hosted=mode==="supabase"&&hostedAiAvailable();
  const allowed=((import.meta.env.DEV&&mode==="mock")||hosted)&&appointmentAiAllowed(route,workplaceId)&&!!loadRecordDetail;
  async function generate(){
    if(lock.current||!allowed||!loadRecordDetail)return;
    lock.current=true;setBusy(true);setFailed(false);setResult(undefined);
    try{
      let source:OrganizationSource="mock";
      let sectionOrder:readonly string[]=[];
      const next=await generateCheckedDoctorOverview(route,workplaceId,records,loadRecordDetail,doctorTransport(value=>{source=value;},hosted?organizeHostedReferences:undefined,value=>{sectionOrder=value;}),()=>live.current,Date.now,hosted);
      if(hosted){const ranks=new Map(Array.from(new Set(sectionOrder)).map((k,i)=>[k,i]));next.sections.sort((a,b)=>(ranks.get(a.key)??999)-(ranks.get(b.key)??999));}
      if(live.current&&appointmentAiAllowed(route,workplaceId)){setOrganization(next.fallback?"fallback":source);setResult(next);}
    }catch{if(live.current)setFailed(true);}
    finally{lock.current=false;if(live.current)setBusy(false);}
  }
  // No fallback activation on live or unspecified access.
  if(!allowed)return null;
  return <section className="space-y-4 rounded-2xl border border-[#CFE3E1] bg-gradient-to-br from-white to-[#EFF8F7] p-5 text-[#0F2744]" aria-label="AI patient overview">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="flex flex-1 items-start gap-3">
        <span className="rounded-xl bg-[#DDF1EF] p-3 text-[#16766F]"><Sparkles size={22} aria-hidden="true"/></span>
        <div><h2 className="text-lg font-bold">AI record overview</h2><p className="mt-1 text-sm text-[#526679]">Review {route.label}'s existing shared records, grouped by clinical topic.</p><p className="mt-2 text-xs font-semibold text-[#16766F]">{hosted?"Source-based organization · no clinical data sent to AI":"Fictional demo · source-based organization"}</p></div>
      </div>
      <button type="button" className="rounded-lg bg-[#0F2744] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#193B60] disabled:opacity-50" disabled={busy} onClick={()=>void generate()}>{busy?"Reviewing records…":result?"Refresh overview":"Generate overview"}</button>
    </div>
    {failed&&<p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{aiUnavailable}</p>}
    {result&&<div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#526679]"><p role="status">{result.recordCount} authorized {result.recordCount===1?"record":"records"} checked · {organizationLabel(organization)} · {new Date(result.generatedAt).toLocaleString("en-PK")}</p><button type="button" className="font-semibold underline" onClick={()=>setResult(undefined)}>Close overview</button></div>
      <div className="grid gap-3 lg:grid-cols-2">{result.sections.map(s=><article key={s.key} className="min-w-0 rounded-xl border border-[#D5E1EB] bg-white p-4">
        <h3 className="flex items-center gap-2 font-bold">{s.key==="laboratory"?<FlaskConical size={17} className="shrink-0 text-[#16766F]"/>:<BookOpenCheck size={17} className="shrink-0 text-[#16766F]"/>}{s.title}</h3>
        {s.entries.length?<ul className="mt-3 space-y-3">{s.entries.map(e=><li key={e.ref} className="border-l-2 border-[#97C9C5] pl-3 text-sm"><p className="whitespace-pre-wrap break-words">{e.text}</p><p className="mt-1 text-xs text-[#526679]"><a className="font-semibold underline" href={"#carelink-record-"+encodeURIComponent(e.recordId)}>{e.recordTitle}</a> · {e.date} · {e.source}</p></li>)}</ul>:<p className="mt-2 text-sm text-[#526679]">No information available.</p>}
      </article>)}</div>
      <p className="flex items-start gap-2 rounded-lg bg-[#EAF3FA] p-3 text-xs text-[#142C40]"><ShieldCheck size={17} className="shrink-0"/>{doctorSummaryNotice}</p>
    </div>}
  </section>;
}
