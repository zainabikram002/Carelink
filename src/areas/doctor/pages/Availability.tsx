import * as React from "react";
import type { BookingBackend, AppointmentWithTime } from "../../booking/backend/rpc";
import type { Slot } from "../../booking/contracts";
import { BookingError } from "../../booking/contracts";
import { bookingTime } from "../../booking/patient-booking";
import { overlapsSlot, scopedSlots, slotStatus, slotTimes } from "../availability";
import type { CalendarDraft } from "../availability";
const panel="rounded-xl border border-[#D5E1EB] bg-white p-5";
const field="w-full rounded-[7px] border border-[#D5E1EB] p-2.5 text-sm focus-visible:outline-2 focus-visible:outline-[#719AC3]";
const button="rounded-[7px] border border-[#D5E1EB] px-3 py-2 text-sm font-semibold text-[#0F2744] hover:bg-[#DBEAFE] disabled:opacity-50";
const primary=button+" bg-[#0F2744] !text-white hover:!bg-[#142C40]";
type Props={api:BookingBackend;contextKey:string;doctorId:string;locationId:string;locationName:string;locationKind:"clinic"|"hospital";eligible:boolean;mode:"mock"|"supabase";onBack?:()=>void};
const empty=():CalendarDraft=>({date:"",start:"",end:""});
const dateFormat=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Karachi",year:"numeric",month:"2-digit",day:"2-digit"});
const clockFormat=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Karachi",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
export function DoctorAvailability(props:Props){
  // A hospital doctor's schedule is appointments only. Never request hospital slot data from this view.
  if(props.locationKind!=="clinic")return <p role="status">Hospital appointment times are managed by the hospital admin.{props.onBack&&<button className={button+" ml-2"} onClick={props.onBack}>Back</button>}</p>;
  if(!props.eligible)return <p role="alert">Appointment times are unavailable for this workplace.</p>;
  return <Workspace key={JSON.stringify([props.contextKey,props.doctorId,props.locationId,props.mode])} {...props}/>;
}
function Workspace({api,doctorId,locationId,locationName,locationKind,mode,onBack}:Props){
  const [data,setData]=React.useState<{slots:Slot[];appointments:AppointmentWithTime[]}>();
  const [error,setError]=React.useState("");
  const [notice,setNotice]=React.useState("");
  const [refresh,setRefresh]=React.useState(0);
  const [form,setForm]=React.useState(false);
  const [editing,setEditing]=React.useState("");
  const [draft,setDraft]=React.useState(empty);
  const [busy,setBusy]=React.useState(false);
  const lock=React.useRef(false),live=React.useRef(true);
  React.useEffect(()=>{live.current=true;return()=>{live.current=false;};},[]);
  React.useEffect(()=>{
    let current=true;
    setData(undefined);
    void Promise.all([api.listSlots(doctorId,locationId),api.listAppointments()]).then(([slots,appointments])=>{
      if(current)setData({slots:scopedSlots(slots,doctorId,locationId,new Date()),appointments:appointments.filter(a=>a.doctorId===doctorId&&a.locationId===locationId)});
    },()=>{if(current)setError("Unable to load appointment times for this workplace.");});
    return()=>{current=false;};
  },[api,doctorId,locationId,refresh]);
  const editable=locationKind==="clinic";
  const times=slotTimes(draft,new Date());
  const overlap=!!(data&&times&&overlapsSlot({id:editing,...times},data.slots));
  function add(){setEditing("");setDraft(empty());setForm(true);setNotice("");setError("");}
  function edit(s:Slot){
    const start=new Date(s.startsAt),end=new Date(s.endsAt);
    if(dateFormat.format(start)!==dateFormat.format(end)){setError("An overnight slot cannot be edited in this screen.");return;}
    setDraft({date:dateFormat.format(start),start:clockFormat.format(start),end:clockFormat.format(end)});setEditing(s.id);setForm(true);setNotice("");setError("");
  }
  async function save(){
    if(lock.current||!editable||!data)return;
    const fresh=slotTimes(draft,new Date());
    if(!fresh||overlapsSlot({id:editing,...fresh},data.slots)||editing&&slotStatus(editing,data.appointments)!=="available"){setError("Choose a future, non-overlapping slot without booking history.");return;}
    lock.current=true;setBusy(true);setNotice("");setError("");
    try{
      const id=editing||crypto.randomUUID();
      const result=await api.upsertAvailability({id,doctorId,locationId,...fresh});
      if(!live.current)return;
      if(result.id!==id||result.doctorId!==doctorId||result.locationId!==locationId)throw new Error("Unexpected slot");
      setNotice("Appointment time saved.");setForm(false);setDraft(empty());setEditing("");setRefresh(n=>n+1);
    }catch(e){
      if(live.current){setError(e instanceof BookingError?e.message:"Could not confirm the appointment time. Review the refreshed list before retrying.");setForm(false);setDraft(empty());setEditing("");setRefresh(n=>n+1);}
    }finally{lock.current=false;if(live.current)setBusy(false);}
  }
  async function remove(s:Slot){
    if(lock.current||!editable||!data||slotStatus(s.id,data.appointments)==="booked")return;
    if(!window.confirm("Remove this appointment time? Patients will no longer be able to book it."))return;
    lock.current=true;setBusy(true);setNotice("");setError("");
    try{
      const result=await api.upsertAvailability(s,"delete");
      if(result.id!==s.id||result.doctorId!==doctorId||result.locationId!==locationId)throw new Error("Unexpected slot");
      if(live.current)setNotice("Appointment time removed.");
    }catch(e){
      if(live.current)setError(e instanceof BookingError?e.message:"Could not confirm removal. Refresh the list.");
    }finally{lock.current=false;if(live.current){setBusy(false);setForm(false);setRefresh(n=>n+1);}}
  }
  return <section className="space-y-5 text-[#142C40]">
    {onBack&&<button className={button} onClick={onBack}>← Back to schedule</button>}
    <header className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-2xl font-bold text-[#0F2744]">Appointment times</h1><p className="text-sm text-[#64748B]">{locationName} · Pakistan time</p>{mode==="mock"&&<small>Demo scheduling only</small>}</div>{editable&&<button className={primary} disabled={!data||busy} onClick={add}>+ Add appointment time</button>}</header>
    {editable?<p className="text-sm text-[#526679]">Choose times patients can book at your clinic. Remove a time only when no active booking exists.</p>:<p className={panel}>These are the times patients can book. Hospital slots are read-only for doctors; the hospital admin manages them.</p>}
    {notice&&<p role="status">{notice}</p>}{error&&<p role="alert" className="text-red-800">{error}</p>}
    <button className={button} disabled={busy} onClick={()=>{setForm(false);setError("");setRefresh(n=>n+1);}}>Refresh slots</button>
    {!data?<p role="status">{error?"Appointment times unavailable.":"Loading appointment times…"}</p>:<section className={panel}><h2 className="mb-3 text-lg font-bold">Bookable times</h2>
      {!data.slots.length?<p>No upcoming slots at this workplace.</p>:data.slots.map(s=>{const status=slotStatus(s.id,data.appointments);return <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-[#D5E1EB] py-3"><div><strong>{bookingTime.format(new Date(s.startsAt))} – {clockFormat.format(new Date(s.endsAt))}</strong><p className="text-sm">{status==="available"?"Available":status==="booked"?"Booked or completed":"Available · booking history retained"}</p></div>{editable&&status!=="booked"&&<div className="flex gap-2">{status==="available"&&<button className={button} disabled={busy} onClick={()=>edit(s)}>Edit</button>}<button className={button} disabled={busy} aria-label={"Remove appointment time "+bookingTime.format(new Date(s.startsAt))} onClick={()=>void remove(s)}>Remove</button></div>}</div>;})}
    </section>}
    {form&&editable&&data&&<section className={panel+" space-y-3"}><h2 className="font-bold">{editing?"Edit appointment time":"Add clinic appointment time"}</h2>
      <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-3">{(["date","start","end"] as const).map(k=><label key={k} className="block text-sm font-semibold">{k==="date"?"Date":k==="start"?"Start (PKT)":"End (PKT)"}<input type={k==="date"?"date":"time"} className={field} value={draft[k]} onChange={e=>setDraft(old=>({...old,[k]:e.target.value}))}/></label>)}</fieldset>
      <p className="text-sm text-[#64748B]">Same-day future times only. The backend also checks for overlap across all your workplaces.</p>
      {overlap&&<p role="alert" className="text-red-800">Overlaps another slot at this workplace.</p>}
      <div className="flex gap-2"><button className={button} disabled={busy} onClick={()=>setForm(false)}>Cancel</button><button className={primary} disabled={busy||!times||overlap} onClick={()=>void save()}>{busy?"Saving…":"Save appointment time"}</button></div>
    </section>}
  </section>;
}
