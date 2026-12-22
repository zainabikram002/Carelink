import * as React from "react";
import { authorizedDetail, findRoutes, recordGroups, remainingSeconds, visibleRecords } from "../clinical";
import type { CareRoute, SharedRecord, RecordDetail } from "../clinical";
import { reportReviewDraft } from "../workflows";
import type { SummaryReadPort } from "../backend/patient-read-port";
import { PatientBodyMap } from "./PatientBodyMap";
import { ReportFileViewer } from "./ReportFilePreview";
import type { ReportFilePort } from "../backend/report-file-port";
import type { BodyChart } from "../body-map";
import { MedicalSummary } from "./MedicalSummary";
import { hostedAiAvailable } from "../../ai-insights/hosted-client";
import { DoctorAiOverview } from "./DoctorAiOverview";
import { DoctorLabExplanation } from "./DoctorLabExplanation";
import { ClinicalActions } from "./ClinicalActions";
import type { ClinicalActionProps } from "./ClinicalActions";

type Load<T> = { kind:"loading" | "denied" | "error" } | { kind:"ready"; data:T };
type Base = { workplaceId:string; workplace:string; retry:()=>void; switchAccess:()=>void };
const card = "rounded-xl border border-[#D5E1EB] bg-white p-5 text-[#142C40]";
const button = "rounded-[7px] border border-[#D5E1EB] px-3 py-2 text-sm font-semibold text-[#0F2744] hover:bg-[#DBEAFE] disabled:opacity-50";
const input = "block w-full rounded-[7px] border border-[#D5E1EB] p-3";
const sources = {hospital_verified:"Hospital verified",clinic_verified:"Clinic verified",lab_submitted:"Lab submitted",patient_uploaded:"Patient uploaded"};
function useClock() {
  const [,refresh] = React.useReducer((n:number)=>n+1,0);
  React.useEffect(()=>{
    const timer=window.setInterval(refresh,1000);
    document.addEventListener("visibilitychange",refresh);
    return ()=>{window.clearInterval(timer);document.removeEventListener("visibilitychange",refresh);};
  },[]);
  return Date.now();
}
function Feedback({kind,base}:{kind:string; base:Base}) {
  if(kind==="loading") return <p role="status">Loading…</p>;
  const denied=kind==="denied";
  return <section className={card} role="alert">
    {denied?"Access unavailable or expired. ":"Unable to load this view. "}
    <button className={button} onClick={denied?base.switchAccess:base.retry}>{denied?"Switch access":"Retry"}</button>
  </section>;
}
export function MyPatients(props:Base & { routes:Load<readonly CareRoute[]>; open:(routeId:string)=>void; accessLabel?:string; heading?:string; actionLabel?:string }) {
  const [query,setQuery]=React.useState("");
  const now=useClock();
  if(props.routes.kind!=="ready") return <Feedback kind={props.routes.kind} base={props}/>;
  const rows=findRoutes(props.routes.data,props.workplaceId,now,query);
  return <section className="space-y-4 text-[#0F2744]">
    <h1 className="text-2xl font-bold">{props.heading??"My patients"}</h1>
    <p>{props.accessLabel??"Active appointment access"} at {props.workplace}</p>
    <div className={card}>
      <h2 className="mb-3 text-lg font-bold">Patients with authorized records</h2>
      <label>Search by name or masked reference
        <input type="search" className={input} value={query} onChange={e=>setQuery(e.target.value)}/>
      </label>
      {!rows.length && <p className="mt-4" role="status">{query?"No matching patients.":"No active patient access at this workplace. Select the appropriate workplace or check the appointment window."} <button className={button} onClick={query?()=>setQuery(""):props.retry}>{query?"Clear search":"Refresh"}</button></p>}
      {rows.map(row=><div key={row.id} className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[#D5E1EB] pt-3">
        <div><strong>{row.label}</strong><small className="block">{row.maskedRef} · {row.visit}</small></div>
        <button className={button} onClick={()=>remainingSeconds(row,props.workplaceId,Date.now())?props.open(row.id):props.retry()}>{props.actionLabel??"View patient records"}</button>
      </div>)}
    </div>
  </section>;
}
type Chart = { route:CareRoute; records:readonly SharedRecord[]; severeAllergy:string|null };
type ChartProps = Base & {
  chart:Load<Chart>; expectedPatientId:string; expectedSessionId:string;
  openRecord?:(id:string)=>void; loadRecordDetail?:(id:string)=>Promise<RecordDetail>; summaryPort?:SummaryReadPort; reportFiles?:ReportFilePort; mode?:"mock"|"supabase"; endSession:(id:string)=>Promise<void>;
  review:(recordId:string,remarks:string)=>Promise<void>;
  prescribe?:()=>void; emergency?:()=>void; accessLabel?:string;
  bodyMap?:{active:boolean;open:()=>void;back:()=>void;loadChart:()=>Promise<BodyChart>};
  clinicalActions?:Omit<ClinicalActionProps,"route"|"workplaceId"|"records"|"onRefresh">;
};
export function ClinicalRecords(props:ChartProps) {
  const now=useClock();
  if(props.chart.kind!=="ready") return <Feedback kind={props.chart.kind} base={props}/>;
  const data=props.chart.data;
  const r=data.route;
  const seconds=remainingSeconds(r,props.workplaceId,now);
  if(!seconds || r.patientId!==props.expectedPatientId || r.id!==props.expectedSessionId)
    return <Feedback kind="denied" base={props}/>;
  return <ActiveChart key={r.id} actions={props} route={r} seconds={seconds}
    allergy={data.severeAllergy} records={visibleRecords(data.records,r,props.workplaceId,now)}/>;
}
function ActiveChart({actions,route,seconds,allergy,records}:{
  actions:ChartProps;route:CareRoute;seconds:number;allergy:string|null;records:SharedRecord[]
}) {
  const [tab,setTab]=React.useState<"records"|"actions">("records");
  const [closing,setClosing]=React.useState(false);
  const [ended,setEnded]=React.useState(false);
  const [error,setError]=React.useState(false);
  async function close() {
    setClosing(true);setError(false);
    try { await actions.endSession(route.id);setEnded(true); }
    catch {setError(true);}
    finally {setClosing(false);}
  }
  if(ended || closing) return <p role="status">{ended?"Session ended.":"Ending access…"}</p>;
  if(error) return <Feedback kind="error" base={actions}/>;
  return <section className="space-y-4 text-[#0F2744]">
    <h1 className="text-2xl font-bold">{actions.bodyMap?.active?"Patient body map":route.label+" · Clinical records"}</h1>
    {allergy ? <p role="alert" className="rounded-xl bg-red-50 p-3 font-bold text-red-800">Severe allergy · {allergy}</p> : <p className="text-sm text-muted">Allergy information is not confirmed by this chart.</p>}
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#DBEAFE] p-4">
      <div>{route.label} · {route.maskedRef} · {actions.workplace}<br/>
        {route.accessType==="lookup"?"Approved lookup access":actions.accessLabel??"Appointment access"} · <span role="timer">{Math.floor(seconds/60)}m {seconds%60}s remaining</span></div>
      <button className={button} onClick={()=>void close()}>End access</button>
    </div>
    {seconds<=120&&<p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Access will lock in less than two minutes. Continue only if you still need the chart.</p>}
    {actions.bodyMap?.active?<PatientBodyMap route={route} workplaceId={actions.workplaceId} loadChart={actions.bodyMap.loadChart} loadRecordDetail={actions.loadRecordDetail} reportFiles={actions.reportFiles} mode={actions.mode} back={actions.bodyMap.back}/>:<>
    {actions.summaryPort&&<MedicalSummary key={JSON.stringify(records.map(r=>[r.id,r.title,r.date,r.source,r.reviewed]))} route={route} workplaceId={actions.workplaceId} port={actions.summaryPort} mode={actions.mode??"supabase"}/>}
    {((import.meta.env.DEV&&actions.mode==="mock")||(actions.mode==="supabase"&&hostedAiAvailable()))&&tab==="records"&&<DoctorAiOverview route={route} workplaceId={actions.workplaceId} records={records} loadRecordDetail={actions.loadRecordDetail} mode={actions.mode??"supabase"}/>}
    <div className="flex flex-wrap gap-2">{actions.bodyMap&&<button className={button+" bg-white"} onClick={actions.bodyMap.open}>Patient body map</button>}<button className={button+(tab==="records"?" bg-[#DBEAFE]":" bg-white")} aria-pressed={tab==="records"} onClick={()=>setTab("records")}>Shared records and reports ({records.length})</button>{actions.clinicalActions&&<button className={button+(tab==="actions"?" bg-[#DBEAFE]":" bg-white")} aria-pressed={tab==="actions"} onClick={()=>setTab("actions")}>Clinical actions</button>}</div>
    {tab==="actions"&&actions.clinicalActions?<ClinicalActions {...actions.clinicalActions} route={route} workplaceId={actions.workplaceId} records={records} onRefresh={actions.retry}/>:!actions.clinicalActions&&actions.prescribe&&<button className={button} onClick={actions.prescribe}>Add prescription</button>}
    {tab==="records"&&[recordGroups[2],recordGroups[3],recordGroups[0],recordGroups[1]].map(([heading,kinds])=>{
      const items=records.filter(r=>kinds.some(k=>k===r.kind));
      return <details key={heading} className={card} open>
        <summary className="cursor-pointer font-bold">{heading} ({items.length})</summary>
        {!items.length && <p className="pt-3">No shared records in this group.</p>}
        {items.map(r=><article key={r.id} id={"carelink-record-"+encodeURIComponent(r.id)} className="mt-4 space-y-2 border-t border-[#D5E1EB] pt-3">
          <strong>{r.title}</strong>
          <p className="text-sm">{r.date} · {sources[r.source]} {r.reviewed?"· Reviewed by doctor":""}</p>
          {actions.loadRecordDetail?<RecordViewer record={r} route={route} workplaceId={actions.workplaceId} load={actions.loadRecordDetail}/>:actions.openRecord&&<button className={button} onClick={()=>actions.openRecord?.(r.id)}>{["lab","imaging","upload"].includes(r.kind)?"View report":"View record"}</button>}
          {((import.meta.env.DEV&&actions.mode==="mock")||(actions.mode==="supabase"&&hostedAiAvailable()))&&r.kind==="lab"&&actions.loadRecordDetail&&<DoctorLabExplanation record={r} route={route} workplaceId={actions.workplaceId} load={actions.loadRecordDetail} mode={actions.mode??"supabase"}/>}
          {(["lab","imaging","upload"].includes(r.kind)) && (actions.reportFiles ? <ReportFileViewer record={r} route={route} workplaceId={actions.workplaceId} port={actions.reportFiles} mode={actions.mode??"supabase"}/> : <p className="text-xs text-[#526679]">Original file preview awaits the protected report service.</p>)}
          {(["lab","imaging","upload"].includes(r.kind)) && !r.reviewed &&
            <Review recordId={r.id} save={actions.review} refresh={actions.retry}/>}
        </article>)}
      </details>;
    })}
    {actions.emergency && <button className={button} onClick={actions.emergency}>Emergency access</button>}
    </>}
  </section>;
}
function RecordViewer({record,route,workplaceId,load}:{record:SharedRecord;route:CareRoute;workplaceId:string;load:(id:string)=>Promise<RecordDetail>}){
  const [detail,setDetail]=React.useState<RecordDetail>();
  const [busy,setBusy]=React.useState(false);
  const [failed,setFailed]=React.useState(false);
  const live=React.useRef(true),lock=React.useRef(false);
  React.useEffect(()=>{live.current=true;return()=>{live.current=false;};},[]);
  async function view(){
    if(lock.current||!remainingSeconds(route,workplaceId,Date.now()))return;
    lock.current=true;setBusy(true);setFailed(false);setDetail(undefined);
    try{
      const result=await load(record.id);
      if(!authorizedDetail(result,record,route,workplaceId,Date.now()))throw Error("Record access unavailable");
      if(live.current)setDetail(result);
    }catch{if(live.current)setFailed(true);}
    finally{lock.current=false;if(live.current)setBusy(false);}
  }
  const safe=detail&&authorizedDetail(detail,record,route,workplaceId,Date.now());
  return <div className="space-y-2">
    <button className={button} disabled={busy} aria-expanded={!!safe} onClick={()=>safe?setDetail(undefined):void view()}>{busy?"Checking access…":safe?"Close record":["lab","imaging","upload"].includes(record.kind)?"View report":"View record"}</button>
    {failed&&<p role="alert">Report unavailable or access expired. Refresh the patient chart.</p>}
    {safe&&detail&&<section className="rounded-lg border border-[#D5E1EB] bg-[#F8FAFC] p-4 space-y-2" aria-label="Record preview"><h3 className="font-bold">{detail.record.title}</h3><p className="text-sm">{sources[detail.record.source]} · {detail.record.date}</p>{detail.facts.length?detail.facts.map((f,i)=><p key={i} className="text-sm whitespace-pre-wrap break-words">{f.text}</p>):<p className="text-sm">No information available for the record content.</p>}</section>}
  </div>;
}
function Review({recordId,save,refresh}:{recordId:string;save:ChartProps["review"];refresh:()=>void}) {
  const [text,setText]=React.useState("");
  const [state,setState]=React.useState<"idle"|"saving"|"saved"|"error">("idle");
  const submitting=React.useRef(false), alive=React.useRef(true);
  React.useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  return <details><summary className="cursor-pointer text-sm font-bold">Review report</summary>
    <form className="mt-2 space-y-2" onSubmit={async e=>{
      e.preventDefault();
      if(!text.trim() || state!=="idle" || submitting.current) return;
      submitting.current=true;setState("saving");
      try {const draft=reportReviewDraft(recordId,text);await save(draft.recordId,draft.remarks);if(alive.current){setText("");setState("saved");refresh();}}
      catch {if(alive.current)setState("error");}
      finally {submitting.current=false;}
    }}>
      <label>Interpretation and remarks<textarea className={input} value={text} required maxLength={4000}
        disabled={state!=="idle"} onChange={e=>setText(e.target.value)}/></label>
      <button className={button} disabled={!text.trim() || state!=="idle"}>Save separate review</button>
      {state==="error"&&<button type="button" className={button} onClick={refresh}>Refresh chart</button>}
      <p role="status">{{idle:"",saving:"Saving…",saved:"Review saved.",error:"Review could not be confirmed. Check access and refresh."}[state]}</p>
    </form>
  </details>;
}
