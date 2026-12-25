import * as React from "react";
import type { CareRoute } from "../clinical";
import { remainingSeconds } from "../clinical";
import { noInformation, summaryFingerprint } from "../medical-summary";
import type { SummaryPreview, SummaryReadPort } from "../backend/patient-read-port";
import { PatientReadError } from "../backend/patient-read-port";
const button="rounded-[7px] border border-[#D5E1EB] px-3 py-2 text-sm font-semibold text-[#0F2744] hover:bg-[#DBEAFE] disabled:opacity-50";
const primary=button+" bg-[#0F2744] !text-white hover:!bg-[#142C40]";
const dateLabel=(s:string)=>new Date(s).toLocaleString("en-PK",{timeZone:"Asia/Karachi",dateStyle:"medium",timeStyle:"short"})+" PKT";
export function MedicalSummary({route,workplaceId,port,mode}:{route:CareRoute;workplaceId:string;port:SummaryReadPort;mode:"mock"|"supabase"}){
  const [preview,setPreview]=React.useState<SummaryPreview>();
  const [used,setUsed]=React.useState(false);
  const [busy,setBusy]=React.useState(false);
  const [notice,setNotice]=React.useState("");
  const [error,setError]=React.useState("");
  const lock=React.useRef(false),live=React.useRef(true);
  React.useEffect(()=>{live.current=true;return()=>{live.current=false;};},[]);
  const active=()=>remainingSeconds(route,workplaceId,Date.now())>0;
  async function run(download=false){
    if(lock.current||!active()||(download&&(!preview||used||Date.parse(preview.expiresAt)<=Date.now())))return;
    lock.current=true;setBusy(true);setError("");setNotice("");
    try{
      // Load the PDF renderer before revalidating to avoid an asynchronous gap before saving.
      const renderer=download?await import("../summary-pdf"):undefined;
      if(download&&preview&&renderer){
        const authorized=await port.authorizeDownload(preview.previewId);
        if(!live.current||!active())return;
        if(authorized.previewId!==preview.previewId||authorized.route.id!==route.id||authorized.route.patientId!==route.patientId||
          authorized.route.workplaceId!==workplaceId||authorized.summary.generatedAt!==preview.summary.generatedAt||
          summaryFingerprint(authorized.summary)!==summaryFingerprint(preview.summary)||Date.parse(authorized.expiresAt)<=Date.now())throw new PatientReadError("SUMMARY_CHANGED");
        setUsed(true);
        renderer.downloadSummaryPdf(authorized.summary,mode==="mock");setNotice("PDF download requested.");
      }else{
        const next=await port.prepare();
        if(!live.current||!active())return;
        if(next.route.id!==route.id||next.route.patientId!==route.patientId||next.route.workplaceId!==workplaceId||Date.parse(next.expiresAt)<=Date.now())throw new PatientReadError("FORBIDDEN");
        setUsed(false);setPreview(next);
      }
    }catch(e){if(live.current){
      if(e instanceof Error&&e.message==="PDF font does not support some characters. Multilingual export is not available yet.")setError(e.message);
      else{setPreview(undefined);setError(e instanceof PatientReadError&&e.code==="SUMMARY_CHANGED"?e.message:"Could not confirm current authorized records. Refresh the patient chart before generating a summary.");}
    }}
    finally{lock.current=false;if(live.current)setBusy(false);}
  }
  if(!active())return null;
  return <section className="rounded-xl border border-[#D5E1EB] bg-white p-5 space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-bold text-lg">Medical summary</h2><p className="text-sm text-[#526679]">Create a patient-specific PDF from currently shared records. Missing details are marked explicitly.</p></div><button className={primary} disabled={busy} onClick={()=>void run()}>{busy?"Checking access…":"Generate medical summary"}</button></div>
    {mode==="mock"&&<p className="text-xs text-[#526679]">Fictional rehearsal — no real medical records.</p>}
    {error&&<p role="alert" className="text-red-800">{error}</p>}
    {notice&&<p role="status" className="text-sm">{notice}</p>}
    {preview&&<div className="space-y-4 rounded-xl border border-[#DDE3EA] bg-[#F8FAFC] p-4" aria-label="Medical summary preview" role="region">
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-xl font-bold">Medical summary preview</h3><button className={button} disabled={busy} onClick={()=>{setPreview(undefined);setNotice("");}}>Close preview</button></div>
      <dl className="grid sm:grid-cols-2 gap-3 text-sm"><div><dt className="text-[#526679]">Patient</dt><dd className="font-bold">{preview.summary.patientName}</dd></div><div><dt className="text-[#526679]">Masked patient reference</dt><dd>{preview.summary.maskedRef}</dd></div><div><dt className="text-[#526679]">Generated</dt><dd>{dateLabel(preview.summary.generatedAt)}</dd></div></dl>
      {preview.summary.sections.map(s=><section key={s.key} className="border-t border-[#D5E1EB] pt-3"><h4 className="font-bold">{s.title}</h4>{s.entries.length?<ul className="space-y-2 mt-2">{s.entries.map((e,i)=><li key={i} className="rounded-lg bg-white p-3 text-sm"><p>{e.text}</p><p className="mt-1 text-xs text-[#526679]">{e.source} · {e.recordTitle} · {e.date}</p></li>)}</ul>:<p className="text-sm text-[#526679]">{noInformation}</p>}</section>)}
      <p className="text-xs text-[#526679]">This summary contains shared information only. Original records remain unchanged. Once downloaded, copies cannot be recalled.</p>
      <button className={primary} disabled={busy||used||Date.parse(preview.expiresAt)<=Date.now()} onClick={()=>void run(true)}>Download PDF</button>
      {(used||Date.parse(preview.expiresAt)<=Date.now())&&<p className="text-xs text-[#526679]">Generate a fresh preview for another download.</p>}
    </div>}
  </section>;
}
