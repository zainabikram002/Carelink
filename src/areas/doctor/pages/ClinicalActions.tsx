import * as React from "react";
import { bodyRegionOptions } from "../body-map";
import type { CareRoute, SharedRecord } from "../clinical";
import { remainingSeconds } from "../clinical";
import type { ConsultationDraft, DiagnosisDraft, PrescriptionDraft, DemoDrug, SafetyWarning, Medication } from "../clinical-actions";
import { contextOf, validConsultation, validDiagnosis, validPrescription, canSubmitPrescription, validStopReason } from "../clinical-actions";
import type { ClinicalPort } from "../backend/clinical-port";
import { ClinicalRequestError } from "../backend/clinical-port";
const panel="rounded-xl border border-[#D5E1EB] bg-white p-5";
const field="w-full rounded-[7px] border border-[#D5E1EB] p-2.5 text-sm focus-visible:outline-2 focus-visible:outline-[#719AC3]";
const button="rounded-[7px] border border-[#D5E1EB] px-3 py-2 text-sm font-semibold text-[#0F2744] hover:bg-[#DBEAFE] disabled:opacity-50";
const primary=button+" bg-[#0F2744] !text-white hover:!bg-[#142C40]";
export type ClinicalActionProps={api:ClinicalPort;route:CareRoute;workplaceId:string;records:SharedRecord[];formulary:DemoDrug[];icdCodes:string[];fictionalDemo:boolean;onRefresh:()=>void};
const today=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Karachi",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const initialConsultation=():ConsultationDraft=>({date:today(),chiefComplaint:"",findings:"",examination:"",assessment:"",plan:""});
const initialDiagnosis=():DiagnosisDraft=>({date:today(),name:"",icd10:"",description:"",consultationId:"",bodyRegion:"",remarks:""});
const initialPrescription=():PrescriptionDraft=>({drug:"",strength:"",dose:"",route:"",frequency:"",duration:"",instructions:"",startDate:today()});
function TextFields<T extends Record<string,string>>({draft,fields,change}:{draft:T;fields:Array<[keyof T,string,"text"|"date"|"area"]>;change:(key:keyof T,value:string)=>void}){
  return <div className="grid gap-3 sm:grid-cols-2">{fields.map(([k,label,type])=><label key={String(k)} className="block text-sm font-semibold">{label}{type==="area"?<textarea className={field} rows={3} maxLength={2000} value={draft[k]} onChange={e=>change(k,e.target.value)}/>:<input className={field} type={type} value={draft[k]} maxLength={200} onChange={e=>change(k,e.target.value)}/>}</label>)}</div>;
}
export function ClinicalActions(props:ClinicalActionProps){return <Workspace key={JSON.stringify([props.route.id,props.route.patientId,props.workplaceId])} {...props}/>;}
function Workspace({api,route,workplaceId,records,formulary,icdCodes,fictionalDemo,onRefresh}:ClinicalActionProps){
  const [tab,setTab]=React.useState<"consultation"|"diagnosis"|"prescription"|"medications">("consultation");
  const [consult,setConsult]=React.useState(initialConsultation);
  const [diagnosis,setDiagnosis]=React.useState(initialDiagnosis);
  const [rx,setRx]=React.useState(initialPrescription);
  const [warnings,setWarnings]=React.useState<SafetyWarning[]>();
  const [checked,setChecked]=React.useState<PrescriptionDraft>();
  const [override,setOverride]=React.useState("");
  const [meds,setMeds]=React.useState<Medication[]>();
  const [stopId,setStopId]=React.useState("");
  const [reason,setReason]=React.useState("");
  const [busy,setBusy]=React.useState(false);
  const [notice,setNotice]=React.useState("");
  const [error,setError]=React.useState("");
  const [recovery,setRecovery]=React.useState(false);
  const ref=React.useRef(false),live=React.useRef(true);
  React.useEffect(()=>{live.current=true;return()=>{live.current=false;};},[]);
  const active=()=>!!remainingSeconds(route,workplaceId,Date.now());
  const consultationIds=records.filter(r=>r.kind==="consultation").map(r=>r.id);
  function clearSafety(){setChecked(undefined);setWarnings(undefined);setOverride("");}
  function updateRx(k:keyof PrescriptionDraft,value:string){setRx(old=>({...old,[k]:value}));clearSafety();}
  async function run(work:()=>Promise<void>,mutation=false){
    if(ref.current||recovery)return;
    if(!active()){setError("Access expired. Refresh your patient session.");return;}
    ref.current=true;setBusy(true);setError("");setNotice("");
    try{await work();}
    catch(e){if(live.current){
      setError(e instanceof ClinicalRequestError?e.message:"Request could not be confirmed. Refresh the chart.");
      if(mutation){setRecovery(true);clearSafety();}
    }}finally{ref.current=false;if(live.current)setBusy(false);}
  }
  async function saved(work:()=>Promise<void>){
    await run(async()=>{await work();if(!live.current)return;setNotice("Saved. Refreshing clinical records…");setConsult(initialConsultation());setDiagnosis(initialDiagnosis());setRx(initialPrescription());setStopId("");setReason("");setMeds(undefined);clearSafety();onRefresh();},true);
  }
  function refreshMeds(){setMeds(undefined);setStopId("");void run(async()=>{const rows=await api.listActive(route.patientId);if(live.current&&active())setMeds(rows);});}
  if(!active())return <p role="alert">Patient session has expired.</p>;
  return <section className={panel+" space-y-4"}>
    <h2 className="text-lg font-bold">Clinical actions</h2>
    <div className="flex flex-wrap gap-2">{(["consultation","diagnosis","prescription","medications"] as const).filter(t=>route.accessType!=="lookup"||t==="consultation").map(t=><button key={t} className={button} disabled={busy||recovery} aria-pressed={t===tab} onClick={()=>{setTab(t);setNotice("");setError("");setStopId("");clearSafety();if(t==="medications")refreshMeds();}}>{t==="consultation"?"Add consultation":t==="diagnosis"?"Add diagnosis":t==="prescription"?"Add prescription":"Active medications"}</button>)}</div>
    {notice&&<p role="status">{notice}</p>}{error&&<p role="alert" className="text-red-800">{error}</p>}
    {recovery&&<button className={button} onClick={()=>{setRecovery(false);setError("");setMeds(undefined);onRefresh();}}>Refresh chart before retrying</button>}
    <fieldset disabled={busy||recovery} className="space-y-3">
      {tab==="consultation"&&<>
        <TextFields draft={consult} fields={[["date","Date","date"],["chiefComplaint","Chief complaint","area"],["findings","Findings","area"],["examination","Examination","area"],["assessment","Assessment","area"],["plan","Plan","area"]]} change={(k,v)=>setConsult(old=>({...old,[k]:v}))}/>
        <button className={primary} disabled={!validConsultation(consult)} onClick={()=>void saved(()=>api.consultation(route.patientId,consult,contextOf(route)))}>Save consultation</button>
      </>}
      {tab==="diagnosis"&&<>
        <TextFields draft={diagnosis} fields={[["date","Date","date"],["name","Diagnosis name","text"],["description","Description","area"],["remarks","Remarks (optional)","area"]]} change={(k,v)=>setDiagnosis(old=>({...old,[k]:v}))}/>
        <label className="block text-sm font-semibold">Body region (optional)<select className={field} value={diagnosis.bodyRegion} onChange={e=>setDiagnosis(old=>({...old,bodyRegion:e.target.value}))}><option value="">Not specified</option>{bodyRegionOptions.map(g=><optgroup key={g.region} label={g.region}>{g.values.map(v=><option key={v} value={v}>{v}</option>)}</optgroup>)}</select></label>
        <label className="block text-sm font-semibold">ICD-10 (optional)<select className={field} disabled={!icdCodes.length} value={diagnosis.icd10} onChange={e=>setDiagnosis(old=>({...old,icd10:e.target.value}))}><option value="">{icdCodes.length?"Not selected":"Catalogue not available"}</option>{icdCodes.map(c=><option key={c}>{c}</option>)}</select></label>
        <label className="block text-sm font-semibold">Linked consultation (optional)<select className={field} value={diagnosis.consultationId} onChange={e=>setDiagnosis(old=>({...old,consultationId:e.target.value}))}><option value="">None</option>{records.filter(r=>r.kind==="consultation").map(r=><option value={r.id} key={r.id}>{r.title} · {r.date}</option>)}</select></label>
        <button className={primary} disabled={!validDiagnosis(diagnosis,consultationIds,icdCodes)} onClick={()=>void saved(()=>api.diagnosis(route.patientId,diagnosis,contextOf(route)))}>Save diagnosis</button>
      </>}
      {tab==="prescription"&&<>
        <p className="rounded-lg bg-[#F8FAFC] p-3 text-sm">Fictional sample rule only — not a clinically validated checker. Decision support only. The prescribing doctor remains responsible.</p>
        {!fictionalDemo?<p role="alert">Prescription demo unavailable for this patient.</p>:<>
          <label className="block text-sm font-semibold">Drug (fictional demo formulary)<select className={field} value={rx.drug} onChange={e=>updateRx("drug",e.target.value)}><option value="">Choose a sample drug</option>{formulary.map(d=><option key={d.key} value={d.key}>{d.label}</option>)}</select></label>
          <TextFields draft={rx} fields={[["startDate","Start date","date"],["strength","Strength","text"],["dose","Dose","text"],["route","Route","text"],["frequency","Frequency","text"],["duration","Duration","text"],["instructions","Instructions (optional)","area"]]} change={updateRx}/>
          <button className={button} disabled={!validPrescription(rx,formulary)} onClick={()=>{clearSafety();void run(async()=>{const result=await api.checkPrescription(route.patientId,rx.drug,rx.dose);if(live.current&&active()){setWarnings(result);setChecked({...rx});}});}}>Check sample safety rules</button>
          {warnings&&<div className="space-y-2" aria-live="polite">{warnings.length?warnings.map((w,i)=><p key={i} role="alert" className="rounded-lg bg-red-50 p-3 text-red-900">{w.message}</p>):<p>No fictional sample rule matched. This is not medical clearance.</p>}
            {warnings.some(w=>w.severity==="severe")&&<label className="block text-sm font-semibold">Override reason (at least 15 characters)<textarea className={field} value={override} maxLength={1000} onChange={e=>setOverride(e.target.value)}/></label>}
          </div>}
          <button className={primary} disabled={!validPrescription(rx,formulary)||!canSubmitPrescription(warnings,checked,rx,override)} onClick={()=>void saved(()=>api.prescribe(route.patientId,rx,override))}>Save fictional prescription</button>
        </>}
      </>}
      {tab==="medications"&&<>
        <p className="text-sm">Authorized active medications. Only the original prescriber can record a stop.</p>
        <button className={button} onClick={refreshMeds}>Refresh medications</button>
        {meds&&(!meds.length?<p>No visible active medications.</p>:meds.map(m=><div key={m.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-[#D5E1EB] py-3"><div><strong>{m.drug}</strong><p>{m.strength} · {m.dose} · {m.route} · {m.frequency}</p></div>{m.canStop&&fictionalDemo&&<button className={button} onClick={()=>{setStopId(m.id);setReason("");}}>Record stop</button>}</div>))}
        {stopId&&meds?.some(m=>m.id===stopId&&m.canStop)&&<div className="space-y-2"><label className="block text-sm font-semibold">Reason for stopping<textarea className={field} maxLength={1000} value={reason} onChange={e=>setReason(e.target.value)}/></label><button className={button} onClick={()=>setStopId("")}>Back</button>{" "}<button className={primary} disabled={!validStopReason(reason)} onClick={()=>void saved(()=>api.stop(stopId,reason))}>Confirm stop</button></div>}
      </>}
    </fieldset>
    {busy&&<p role="status">Working…</p>}
  </section>;
}
