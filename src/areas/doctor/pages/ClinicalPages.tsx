import * as React from "react";
import { findRoutes, recordGroups, remainingSeconds, visibleRecords } from "../clinical";
import type { CareRoute, SharedRecord } from "../clinical";
import { reportReviewDraft } from "../workflows";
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
export function MyPatients(props:Base & { routes:Load<readonly CareRoute[]>; open:(routeId:string)=>void }) {
  const [query,setQuery]=React.useState("");
  const now=useClock();
  if(props.routes.kind!=="ready") return <Feedback kind={props.routes.kind} base={props}/>;
  const rows=findRoutes(props.routes.data,props.workplaceId,now,query);
  return <section className="space-y-4 text-[#0F2744]">
    <h1 className="text-2xl font-bold">My patients</h1>
    <p>Active appointment access at {props.workplace}</p>
    <div className={card}>
      <h2 className="mb-3 text-lg font-bold">Recent patient work</h2>
      <label>Search by name or masked reference
        <input type="search" className={input} value={query} onChange={e=>setQuery(e.target.value)}/>
      </label>
      {!rows.length && <p className="mt-4" role="status">{query?"No matching patients.":"No active visits."} <button className={button} onClick={query?()=>setQuery(""):props.retry}>{query?"Clear search":"Refresh"}</button></p>}
      {rows.map(row=><div key={row.id} className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[#D5E1EB] pt-3">
        <div><strong>{row.label}</strong><small className="block">{row.maskedRef} · {row.visit}</small></div>
        <button className={button} onClick={()=>remainingSeconds(row,props.workplaceId,Date.now())?props.open(row.id):props.retry()}>Open route</button>
      </div>)}
    </div>
  </section>;
}
type Chart = { route:CareRoute; records:readonly SharedRecord[]; severeAllergy:string|null };
type ChartProps = Base & {
  chart:Load<Chart>; expectedPatientId:string; expectedSessionId:string;
  openRecord:(id:string)=>void; endSession:(id:string)=>Promise<void>;
  review:(recordId:string,remarks:string)=>Promise<void>;
  prescribe?:()=>void; emergency?:()=>void;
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
    <h1 className="text-2xl font-bold">Clinical records</h1>
    {allergy && <p role="alert" className="rounded-xl bg-red-50 p-3 font-bold text-red-800">Severe allergy · {allergy}</p>}
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#DBEAFE] p-4">
      <div>{route.label} · {route.maskedRef} · {actions.workplace}<br/>
        Appointment access · <span role="timer">{Math.floor(seconds/60)}m {seconds%60}s remaining</span></div>
      <button className={button} onClick={()=>void close()}>End access</button>
    </div>
    {actions.clinicalActions?<ClinicalActions {...actions.clinicalActions} route={route} workplaceId={actions.workplaceId} records={records} onRefresh={actions.retry}/>:actions.prescribe&&<button className={button} onClick={actions.prescribe}>Add prescription</button>}
    {recordGroups.map(([heading,kinds])=>{
      const items=records.filter(r=>kinds.some(k=>k===r.kind));
      return <details key={heading} className={card}>
        <summary className="cursor-pointer font-bold">{heading} ({items.length})</summary>
        {!items.length && <p className="pt-3">No shared records in this group.</p>}
        {items.map(r=><article key={r.id} className="mt-4 space-y-2 border-t border-[#D5E1EB] pt-3">
          <strong>{r.title}</strong>
          <p className="text-sm">{r.date} · {sources[r.source]} {r.reviewed?"· Reviewed by doctor":""}</p>
          <button className={button} onClick={()=>actions.openRecord(r.id)}>View</button>
          {(r.kind==="lab" || r.kind==="upload") && !r.reviewed &&
            <Review recordId={r.id} save={actions.review} refresh={actions.retry}/>}
        </article>)}
      </details>;
    })}
    {actions.emergency && <button className={button} onClick={actions.emergency}>Emergency access</button>}
  </section>;
}
function Review({recordId,save,refresh}:{recordId:string;save:ChartProps["review"];refresh:()=>void}) {
  const [text,setText]=React.useState("");
  const [state,setState]=React.useState<"idle"|"saving"|"saved"|"error">("idle");
  return <details><summary className="cursor-pointer text-sm font-bold">Review report</summary>
    <form className="mt-2 space-y-2" onSubmit={async e=>{
      e.preventDefault();
      if(!text.trim() || state!=="idle") return;
      const draft=reportReviewDraft(recordId,text);
      setState("saving");
      try {await save(draft.recordId,draft.remarks);setText("");setState("saved");}
      catch {setState("error");}
    }}>
      <label>Interpretation and remarks<textarea className={input} value={text} required maxLength={4000}
        disabled={state!=="idle"} onChange={e=>setText(e.target.value)}/></label>
      <button className={button} disabled={!text.trim() || state!=="idle"}>Save separate review</button>
      {state==="error"&&<button type="button" className={button} onClick={refresh}>Refresh chart</button>}
      <p role="status">{{idle:"",saving:"Saving…",saved:"Review saved.",error:"Review could not be confirmed. Check access and refresh."}[state]}</p>
    </form>
  </details>;
}
