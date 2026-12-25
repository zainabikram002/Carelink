import * as React from "react";
import { ArrowRight, Bell, CalendarDays, CalendarCheck, Clock3, UserCheck, CheckCircle2 } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { splitSchedule, visitTime, validDoctorCancelReason } from "../schedule";
import type { DoctorDay, VisitSummary } from "../schedule";
import { appointmentAccessWindow } from "../access-window";

type Outcome = "completed" | "no_show";
type Screen = "schedule" | "patients" | "lookup" | "availability" | "switch" | "notifications";
type Props = {
  state: { kind: "loading" | "denied" | "error" } | { kind: "ready"; day: DoctorDay };
  navigate: (screen: Screen) => void;
  retry: () => void | Promise<boolean>;
  // Parent handles typed mutation, invalidation and refetch before resolving.
  recordOutcome: (id: string, outcome: Outcome) => Promise<void>;
  // Optional until the parent wires the existing authenticated booking RPC.
  cancelAppointment?: (id: string, reason: string) => Promise<void>;
  canEditClinic: boolean;
  lookupEnabled?: boolean;
  notificationCount?: number;
  focusAppointmentId?: string;
  openChart?: (id: string) => void;
};
const panel = "rounded-xl border border-[#DDE3EA] bg-white p-5";
const button = "rounded-[7px] border border-[#D5E1EB] px-3 py-2 text-sm font-semibold text-[#0F2744] hover:bg-[#DBEAFE] focus-visible:outline-2 focus-visible:outline-[#719AC3] disabled:opacity-50";
const labels = { booked: "Confirmed", cancelled: "Cancelled", completed: "Completed", no_show: "No-show" };

function Stats({ items }: { items: [string, number | string, string, LucideIcon][] }) {
  return <div className="grid gap-3 sm:grid-flow-col sm:auto-cols-fr">
    {items.map(([title, count, note, Icon]) => <div key={title} className="relative rounded-xl border border-[#DDE3EA] bg-white px-5 py-4">
      <div className="pr-10 text-sm font-medium text-[#526679]">{title}</div>
      <span className="absolute right-4 top-4 grid h-8 w-8 place-items-center rounded-[7px] bg-[#E7F0FA] text-[#274965]"><Icon size={15} strokeWidth={1.8} aria-hidden="true"/></span>
      <strong className="mt-3 block text-[25px] leading-tight font-extrabold text-[#0F2744]">{count}</strong>
      <div className="mt-1 text-sm text-[#526679]">{note}</div>
    </div>)}
  </div>;
}

function Page({ props, schedule }: { props: Props; schedule: boolean }) {
  const { state, navigate, retry } = props;
  if (state.kind === "loading") return <p role="status">Loading your workspace…</p>;
  if (state.kind === "denied") return <div className={panel}>Access unavailable. <button className={button} onClick={() => navigate("switch")}>Switch access</button></div>;
  if (state.kind !== "ready") return <div role="alert">Unable to load visits. <button className={button} onClick={retry}>Retry</button></div>;
  const day = state.day;
  const groups = splitSchedule(day);
  const shortcuts: [Screen, string, string][] = [
    ["schedule", "Today’s schedule", "Visits at your active workplace"],
    ["patients", "My patients", "Patients with a current care route"],
    ...(props.lookupEnabled?[["lookup", "Lookup requests", "Request and track patient access"] as [Screen,string,string]]:[]),
    ...(props.notificationCount!==undefined?[["notifications", "Notifications", "Appointment and workspace updates"] as [Screen,string,string]]:[])
  ];
  return <section className="space-y-5 text-[#142C40]">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div><div className="mb-1.5 text-xs font-bold uppercase tracking-[0.09em] text-[#587084]">Clinical workspace</div><h1 className="text-[27px] font-extrabold leading-tight tracking-[-0.035em] text-[#0F2744] sm:text-[30px]">{schedule ? "Today’s schedule" : day.greeting}</h1>
      <p className="mt-1 text-[15px] text-[#526679]">Care at {day.workplace}</p></div>
    </header>
    {schedule ? <>
      <Stats items={[["Booked",groups.booked,"Today at this location",CalendarCheck],["Checked in",groups.checkedIn,"Waiting for care",UserCheck],["Completed",groups.today.filter(v=>v.status==="completed").length,"Today at this location",CheckCircle2]]} />
      <VisitList key={day.contextId+":"+(props.focusAppointmentId??"")} focusAppointmentId={props.focusAppointmentId} today={groups.today} upcoming={groups.upcoming} history={groups.history} overdue={groups.overdue} now={Date.parse(day.now)} openChart={props.openChart} save={props.recordOutcome} cancel={props.cancelAppointment} retry={retry}/>
    </> : <>
      <Stats items={[["Today’s visits",groups.today.length,"At active workplace",CalendarDays],...(props.lookupEnabled?[["Pending lookups",day.pendingLookups??"—","Awaiting review",Clock3] as [string,number|string,string,LucideIcon]]:[]),...(props.notificationCount!==undefined?[["Unread notifications",props.notificationCount,"At active workplace",Bell] as [string,number|string,string,LucideIcon]]:[])]} />
      <section className="overflow-hidden rounded-xl border border-[#DDE3EA] bg-white"><h2 className="px-5 py-4 text-lg font-extrabold text-[#0F2744]">Workspace</h2>
        {shortcuts.map(([screen,title,description]) => <div key={screen} className="flex flex-wrap items-center justify-between gap-3 border-t border-[#DDE3EA] px-5 py-4">
          <div><strong className="text-[15px] font-bold text-[#0F2744]">{title}</strong><p className="mt-1 text-sm text-[#526679]">{description}</p></div>
          <button className={button} disabled={screen === "lookup" && !props.lookupEnabled} aria-label={title} onClick={() => navigate(screen)}>
            {screen === "lookup" && !props.lookupEnabled ? "Unavailable" : <span className="flex items-center gap-1.5">Open<ArrowRight size={14} aria-hidden="true"/></span>}
          </button>
        </div>)}
      </section>
    </>}
  </section>;
}
export function DoctorDashboard(props: Props) { return <Page props={props} schedule={false}/>; }
export function DoctorSchedule(props: Props) { return <Page props={props} schedule/>; }

function VisitList({ today, upcoming, history, overdue, now, openChart, save, cancel, retry, focusAppointmentId }: {
  today: VisitSummary[]; upcoming: VisitSummary[]; history: VisitSummary[]; overdue: VisitSummary[]; now: number; openChart?: Props["openChart"]; focusAppointmentId?: string; save: Props["recordOutcome"]; cancel?: Props["cancelAppointment"]; retry: Props["retry"];
}) {
  const [period,setPeriod] = React.useState<"today"|"upcoming"|"overdue"|"history">(()=>upcoming.some(v=>v.id===focusAppointmentId)?"upcoming":overdue.some(v=>v.id===focusAppointmentId)?"overdue":history.some(v=>v.id===focusAppointmentId)?"history":"today");
  const [selected, select] = React.useState<string|undefined>(()=>[...today,...upcoming,...overdue,...history].find(v=>v.id===focusAppointmentId)?.id);
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState("");
  const [needsRefresh,setNeedsRefresh] = React.useState(false);
  const [cancelling,setCancelling] = React.useState(false);
  const [reason,setReason] = React.useState("");
  const lock = React.useRef(false), live = React.useRef(true);
  React.useEffect(()=>{live.current=true;return()=>{live.current=false;};},[]);
  function resetCancel(){setCancelling(false);setReason("");}
  function choose(id?: string){select(id);resetCancel();setMessage("");}
  const rows = period === "history" ? history : period === "upcoming" ? upcoming : period === "overdue" ? overdue : today;
  const current = rows.find(v => v.id === selected);
  async function update(outcome: Outcome) {
    if (!current || lock.current || cancelling || !current.canRecordOutcome || current.status !== "booked" || needsRefresh) return;
    if (!window.confirm("Mark this visit as " + labels[outcome].toLowerCase() + " and end linked access?")) return;
    lock.current=true;setBusy(true); setMessage("");
    try {
      await save(current.id, outcome);
      if(live.current){select(undefined); setMessage("Visit updated.");}
    } catch { if(live.current){setNeedsRefresh(true);setMessage("Could not confirm the change. Refresh the schedule before retrying.");} }
    finally { lock.current=false;if(live.current)setBusy(false); }
  }
  async function submitCancellation(){
    if(!current||!cancel||lock.current||needsRefresh||!cancelling||current.status!=="booked"||!validDoctorCancelReason(reason))return;
    lock.current=true;setBusy(true);setMessage("");
    try{
      await cancel(current.id,reason.trim());
      if(live.current){choose(undefined);setMessage("Appointment cancelled.");}
    }catch{
      if(live.current){resetCancel();setNeedsRefresh(true);setMessage("Could not confirm cancellation. Refresh your schedule before attempting again.");}
    }finally{lock.current=false;if(live.current)setBusy(false);}
  }
  async function recover(){
    if(lock.current)return;
    lock.current=true;setBusy(true);
    try{
      const refreshed=await retry();
      if(live.current&&refreshed!==false){setNeedsRefresh(false);choose(undefined);}
      else if(live.current)setMessage("Refresh could not be confirmed. Try again.");
    }catch{if(live.current)setMessage("Refresh could not be confirmed. Try again.");}
    finally{lock.current=false;if(live.current)setBusy(false);}
  }
  return <section className={panel}>
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-lg font-bold">{period === "history" ? "Appointment history" : period === "upcoming" ? "Upcoming appointments" : period === "overdue" ? "Appointments needing an outcome" : "Today’s appointments"}</h2>
      <div className="flex flex-wrap gap-2" aria-label="Appointment periods">{([ ["today","Today"], ["upcoming","Upcoming days"], ["overdue","Needs outcome"], ["history","History"] ] as const).map(([key,label])=><button key={key} className={button+(period===key?" bg-[#DBEAFE]":"")} aria-pressed={period===key} disabled={busy||needsRefresh} onClick={()=>{setPeriod(key);choose(undefined);}}>{label}</button>)}</div>
    </div>
    {!rows.length ? <p>No appointments for this period. <button className={button} onClick={retry}>Refresh</button></p> :
      <div className="overflow-x-auto"><table className="w-full text-left text-sm">
        <thead className="bg-[#F8FAFC] text-xs uppercase"><tr>{["Patient / visit","Time","Details","Status","Action"].map(t => <th key={t} className="p-3">{t}</th>)}</tr></thead>
        <tbody>{rows.map(v => <tr key={v.id} className="border-t border-[#D5E1EB]">
          <th scope="row" className="p-3">{v.patientLabel}</th>
          <td className="p-3">{visitTime.format(new Date(v.startsAt))}</td>
          <td className="p-3">{v.visitType}</td>
          <td className="p-3">{v.status === "booked" && v.checkedIn ? "Checked in" : labels[v.status]}</td>
          <td><button className={button} disabled={busy||needsRefresh} aria-expanded={selected===v.id} onClick={() => choose(selected===v.id ? undefined : v.id)}>Details</button></td>
        </tr>)}</tbody>
      </table></div>}
    {current && <div className="mt-4 space-y-3 rounded-xl bg-[#F8FAFC] p-4">
      <strong>{current.patientLabel} · {current.visitType}</strong>
      <p>{visitTime.format(new Date(current.startsAt))} · {labels[current.status]}</p>
      {current.status === "booked" && !cancelling && <div className="flex flex-wrap gap-2">
        {openChart&&appointmentAccessWindow(current.status,current.startsAt,now)&&
          <button className={button+" bg-[#0F2744] !text-white"} disabled={busy||needsRefresh} onClick={()=>{if(appointmentAccessWindow(current.status,current.startsAt,Date.now()))openChart(current.id);else retry();}}>Request chart access</button>}
        {current.canRecordOutcome&&<>
          <button className={button} disabled={busy||needsRefresh} onClick={() => void update("completed")}>Mark completed</button>
          <button className={button} disabled={busy||needsRefresh} onClick={() => void update("no_show")}>Mark no-show</button>
        </>}
        {cancel&&<button className={button+" !text-red-700"} disabled={busy||needsRefresh} onClick={()=>{setCancelling(true);setReason("");setMessage("");}}>Cancel appointment</button>}
      </div>}
      {openChart&&current.status==="booked"&&!cancelling&&!appointmentAccessWindow(current.status,current.startsAt,now)&&
        <p className="text-sm text-[#526679]">Chart requests are available only from 24 hours before to 24 hours after the appointment starts, while the booking remains active.</p>}
      {cancel&&cancelling&&current.status==="booked"&&<div className="space-y-3 rounded-lg border border-[#D5E1EB] bg-white p-4">
        <h3 className="font-bold">Cancel appointment?</h3>
        <p className="text-sm text-[#526679]">The booking will be cancelled, linked access will end, and the booking service will notify the patient.</p>
        <label className="block text-sm font-semibold">Cancellation reason
          <textarea className="mt-1 block w-full rounded-lg border border-[#D5E1EB] p-2.5 text-sm" maxLength={1000} rows={3} value={reason} disabled={busy||needsRefresh} onChange={e=>setReason(e.target.value)}/>
        </label>
        <div className="flex flex-wrap gap-2">
          <button className={button} disabled={busy||needsRefresh} onClick={resetCancel}>Keep appointment</button>
          <button className="rounded-lg bg-red-700 px-3 py-2 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-50" disabled={busy||!validDoctorCancelReason(reason)} onClick={()=>void submitCancellation()}>{busy?"Cancelling…":"Confirm cancellation"}</button>
        </div>
      </div>}
    </div>}
    <p role="status">{busy ? "Updating…" : message}</p>
    {needsRefresh&&<button className={button} disabled={busy} onClick={()=>void recover()}>Refresh schedule</button>}
  </section>;
}
