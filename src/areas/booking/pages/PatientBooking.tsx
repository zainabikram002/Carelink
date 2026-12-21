import * as React from "react";
import { BookingError } from "../contracts";
import type { Provider, Slot } from "../contracts";
import type { AppointmentWithTime, BookingBackend } from "../backend/rpc";
import { appointmentGroups, availableFor, bookingTime, canCancel, providerKey, validBooking } from "../patient-booking";

type Props = {
  api: BookingBackend; // stable, memoized by the shared data provider
  patientId: string; // obtained from authenticated patient context, never form input
  contextKey: string; // changes on sign-in, role change, or account switch
  mode: "mock" | "supabase";
  initialView?: "appointments" | "book";
};
const panel="rounded-xl border border-[#D5E1EB] bg-white p-5";
const button="rounded-[7px] border border-[#D5E1EB] px-3 py-2 text-sm font-semibold text-[#0F2744] hover:bg-[#DBEAFE] focus-visible:outline-2 focus-visible:outline-[#719AC3] disabled:opacity-50";
const primary=button+" !border-[#0F2744] bg-[#0F2744] !text-white hover:!bg-[#142C40]";
const field="w-full rounded-[7px] border border-[#D5E1EB] bg-white p-2.5 text-sm focus-visible:outline-2 focus-visible:outline-[#719AC3]";
const statuses={booked:"Confirmed",cancelled:"Cancelled",completed:"Completed",no_show:"No-show"};
type Load<T> = { kind:"loading" } | { kind:"error"; denied:boolean } | { kind:"ready"; value:T };
function denied(e: unknown){return e instanceof BookingError && e.code==="FORBIDDEN";}
function loadError(e: unknown): Load<never> {return {kind:"error",denied:denied(e)};}
function LoadMessage({state,retry,label}:{state:Load<unknown>;retry:()=>void;label:string}){
  if(state.kind==="ready") return null;
  if(state.kind==="loading")return <p role="status">Loading {label}…</p>;
  return <p role="alert">{state.denied?"Access unavailable.":"Unable to load "+label+"."}{" "}{!state.denied&&<button className={button} onClick={retry}>Retry</button>}</p>;
}

export function PatientAppointments(props: Props) {
  // Remount on active identity change; stale closures cannot update a new session.
  return <PatientBookingWorkspace key={JSON.stringify([props.contextKey,props.patientId,props.mode,props.initialView])} {...props}/>;
}
function PatientBookingWorkspace({api,patientId,mode,initialView}:Props){
  const [booking,setBooking]=React.useState(initialView==="book");
  const [providers,setProviders]=React.useState<Load<Provider[]>>({kind:"loading"});
  const [list,setList]=React.useState<Load<AppointmentWithTime[]>>({kind:"loading"});
  const [providerRefresh,setProviderRefresh]=React.useState(0);
  const [listRefresh,setListRefresh]=React.useState(0);
  const [selected,setSelected]=React.useState<Provider>();
  const [slots,setSlots]=React.useState<Load<Slot[]>>({kind:"loading"});
  const [slotsRefresh,setSlotsRefresh]=React.useState(0);
  const [slotId,setSlotId]=React.useState("");
  const [query,setQuery]=React.useState("");
  const [visitType,setVisitType]=React.useState("Consultation");
  const [purpose,setPurpose]=React.useState("");
  const [step,setStep]=React.useState<"choose"|"confirm">("choose");
  const [rescheduling,setRescheduling]=React.useState<AppointmentWithTime>();
  const [replacementSlots,setReplacementSlots]=React.useState<Load<Slot[]>>({kind:"loading"});
  const [replacementRefresh,setReplacementRefresh]=React.useState(0);
  const [replacementId,setReplacementId]=React.useState("");
  const [cancelling,setCancelling]=React.useState<string>();
  const [reason,setReason]=React.useState("");
  const [busy,setBusy]=React.useState(false);
  const [notice,setNotice]=React.useState("");
  const [error,setError]=React.useState("");
  const lock=React.useRef(false);
  const active=React.useRef(true);
  React.useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
  React.useEffect(()=>{
    let current=true;
    setProviders({kind:"loading"});
    void api.searchProviders().then(value=>{if(current)setProviders({kind:"ready",value:value.filter(p=>p.active&&p.approved)});},e=>{if(current)setProviders(loadError(e));});
    return()=>{current=false;};
  },[api,providerRefresh]);
  React.useEffect(()=>{
    let current=true;
    setList({kind:"loading"});
    void api.listAppointments().then(value=>{if(current)setList({kind:"ready",value});},e=>{if(current)setList(loadError(e));});
    return()=>{current=false;};
  },[api,listRefresh]);
  React.useEffect(()=>{
    if(!selected)return;
    let current=true;
    setSlots({kind:"loading"});
    void api.listSlots(selected.doctorId,selected.location.id).then(value=>{if(current)setSlots({kind:"ready",value:availableFor(selected,value,new Date())});},e=>{if(current)setSlots(loadError(e));});
    return()=>{current=false;};
  },[api,selected,slotsRefresh]);
  React.useEffect(()=>{
    if(!rescheduling)return;
    let current=true;
    setReplacementSlots({kind:"loading"});setReplacementId("");
    void api.listSlots(rescheduling.doctorId,rescheduling.locationId).then(value=>{
      if(current)setReplacementSlots({kind:"ready",value:value.filter(s=>s.id!==rescheduling.slotId&&s.doctorId===rescheduling.doctorId&&s.locationId===rescheduling.locationId&&Date.parse(s.startsAt)>Date.now()&&Date.parse(s.endsAt)>Date.parse(s.startsAt)).sort((a,b)=>Date.parse(a.startsAt)-Date.parse(b.startsAt))});
    },e=>{if(current)setReplacementSlots(loadError(e));});
    return()=>{current=false;};
  },[api,rescheduling,replacementRefresh]);
  const providerRows=providers.kind==="ready"?providers.value:[];
  const matches=providerRows.filter(p=>[p.name,p.specialty,p.location.name].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  const groups=appointmentGroups(patientId,list.kind==="ready"?list.value:[],new Date());
  const chosen=slots.kind==="ready"?slots.value.find(s=>s.id===slotId):undefined;
  const cancelRow=groups.upcoming.find(a=>a.id===cancelling);
  function selectProvider(p:Provider){
    setSelected(p);setSlots({kind:"loading"});setSlotsRefresh(n=>n+1);setSlotId("");setStep("choose");setError("");
  }
  function closeBooking(){setBooking(false);setSelected(undefined);setSlotId("");setPurpose("");setStep("choose");setError("");}
  function openBooking(){setNotice("");setError("");setCancelling(undefined);setRescheduling(undefined);setBooking(true);setProviderRefresh(n=>n+1);}
  function refreshList(){setListRefresh(n=>n+1);}
  async function confirm(){
    if(lock.current||!selected||!chosen||list.kind!=="ready"||!validBooking(visitType,purpose))return;
    if(!availableFor(selected,[chosen],new Date()).length){setStep("choose");setSlotId("");setSlotsRefresh(n=>n+1);setError("That time has passed. Choose another.");return;}
    lock.current=true;setBusy(true);setError("");setNotice("");
    try {
      const booked=await api.bookAppointment(chosen.id,patientId,visitType.trim(),purpose.trim());
      if(!active.current)return;
      if(booked.patientId!==patientId||booked.slotId!==chosen.id||booked.status!=="booked")throw new Error("Unexpected confirmation");
      closeBooking();setNotice("Appointment confirmed.");refreshList();
    } catch(e){
      if(!active.current)return;
      if(e instanceof BookingError){
        setError(e.code==="SLOT_TAKEN"?"That time was just booked. Pick another.":e.message);
        setStep("choose");setSlotId("");setSlotsRefresh(n=>n+1);
        if(e.code==="NOT_VERIFIED"||e.code==="FORBIDDEN"){setSelected(undefined);setProviderRefresh(n=>n+1);}
      } else {
        closeBooking();setError("Could not confirm the result. Review your appointments before booking again.");refreshList();
      }
    } finally {lock.current=false;if(active.current)setBusy(false);}
  }
  async function cancel(){
    if(lock.current||!cancelRow||!reason.trim()||reason.trim().length>1000)return;
    if(!canCancel(cancelRow,new Date())){setCancelling(undefined);setError("Patient cancellation closes two hours before the appointment.");refreshList();return;}
    lock.current=true;setBusy(true);setError("");setNotice("");
    try{
      const result=await api.cancelAppointment(cancelRow.id,reason.trim());
      if(!active.current)return;
      if(result.id!==cancelRow.id||result.patientId!==patientId||result.status!=="cancelled")throw new Error("Unexpected cancellation");
      setNotice("Appointment cancelled.");setCancelling(undefined);setReason("");refreshList();
    }catch(e){
      if(!active.current)return;
      setCancelling(undefined);setReason("");setError(e instanceof BookingError?e.message:"Could not confirm cancellation. Review your appointments before retrying.");refreshList();
    }finally{lock.current=false;if(active.current)setBusy(false);}
  }
  async function reschedule(){
    const old=rescheduling;
    const target=replacementSlots.kind==="ready"?replacementSlots.value.find(s=>s.id===replacementId):undefined;
    if(lock.current||!old||!target||list.kind!=="ready")return;
    if(!canCancel(old,new Date())||Date.parse(target.startsAt)<=Date.now()){
      setRescheduling(undefined);setError("This time is no longer eligible. Refresh your appointments.");refreshList();return;
    }
    lock.current=true;setBusy(true);setError("");setNotice("");
    try{
      const result=await api.rescheduleAppointment(old.id,target.id);
      if(!active.current)return;
      if(result.id===old.id||result.slotId!==target.id||result.patientId!==patientId||result.doctorId!==old.doctorId||result.locationId!==old.locationId||result.status!=="booked")throw new Error("Unexpected confirmation");
      setRescheduling(undefined);setNotice("Appointment rescheduled. Your previous time is released.");refreshList();
    }catch(e){
      if(!active.current)return;
      if(e instanceof BookingError&&e.code==="SLOT_TAKEN"){
        setError("That time was just booked. Your original appointment is unchanged. Pick another.");setReplacementRefresh(n=>n+1);
      }else{
        setRescheduling(undefined);setError(e instanceof BookingError?e.message:"Could not confirm the result. Review your appointments before retrying.");refreshList();
      }
    }finally{lock.current=false;if(active.current)setBusy(false);}
  }
  function providerLabel(a:AppointmentWithTime){
    const p=providerRows.find(p=>p.doctorId===a.doctorId&&p.location.id===a.locationId);
    return p?p.name+" · "+p.location.name:"Provider details unavailable";
  }
  function table(title:string,rows:AppointmentWithTime[]){
    return <section className={panel}><h2 className="mb-4 text-lg font-bold">{title}</h2>
      {!rows.length?<p className="text-sm text-[#64748B]">No appointments in this list.</p>:<div className="overflow-x-auto"><table className="w-full text-left text-sm">
        <thead className="bg-[#F8FAFC] text-xs uppercase"><tr>{["Visit","Date & time","Care provider","Status","Action"].map(t=><th key={t} scope="col" className="p-3">{t}</th>)}</tr></thead>
        <tbody>{rows.map(a=><tr key={a.id} className="border-t border-[#D5E1EB]"><th className="p-3" scope="row">{a.visitType}</th><td className="p-3">{bookingTime.format(new Date(a.startsAt))}</td><td className="p-3">{providerLabel(a)}</td><td className="p-3">{a.status==="cancelled"&&a.cancellationReason==="Rescheduled"?"Rescheduled":statuses[a.status]}</td><td className="p-3">{canCancel(a,new Date())?<div className="flex flex-wrap gap-2"><button className={button} disabled={busy||booking||!!rescheduling} onClick={()=>{setCancelling(a.id);setReason("");setNotice("");setError("");}}>Cancel</button><button className={button} disabled={busy||booking||!!cancelling||!!rescheduling} onClick={()=>{setRescheduling(a);setReplacementSlots({kind:"loading"});setNotice("");setError("");}}>Reschedule</button></div>:a.status==="booked"?<small>Cancellation unavailable</small>:"—"}</td></tr>)}</tbody>
      </table></div>}
    </section>;
  }
  return <section className="space-y-5 text-[#142C40]">
    <header className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-2xl font-bold text-[#0F2744]">Appointments</h1><p className="text-sm text-[#64748B]">Manage your visits with participating hospitals and verified clinics.</p>{mode==="mock"&&<p className="mt-1 text-xs font-semibold text-[#64748B]">Demo data · no live bookings</p>}</div>
      {!booking&&<button className={primary} disabled={busy||!!rescheduling||list.kind!=="ready"} onClick={openBooking}>+ Book appointment</button>}
    </header>
    {notice&&<p role="status" className="rounded-lg bg-[#F0FDFA] p-3 text-[#13716B]">{notice}</p>}
    {error&&<p role="alert" className="rounded-lg border border-red-200 p-3 text-red-800">{error}</p>}
    {booking&&<section className={panel}>
      <div className="mb-4 flex items-center justify-between gap-2"><h2 className="text-lg font-bold">{step==="confirm"?"Confirm appointment":"Book an appointment"}</h2><button className={button} disabled={busy} onClick={closeBooking}>Close</button></div>
      {step==="choose"?<div className="space-y-4">
        <label className="block text-sm font-semibold">Search for a doctor, specialty or location<input className={field} value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search providers" /></label>
        <LoadMessage state={providers} label="providers" retry={()=>setProviderRefresh(n=>n+1)}/>
        {providers.kind==="ready"&&<div className="grid gap-2 sm:grid-cols-2">{matches.length?matches.map(p=><button key={providerKey(p)} className={button+" text-left"} aria-pressed={!!selected&&providerKey(selected)===providerKey(p)} onClick={()=>selectProvider(p)}><strong className="block">{p.name}</strong><span className="block font-normal">{p.specialty} · {p.location.name}</span><small>{selected&&providerKey(selected)===providerKey(p)?"Selected":"Choose provider"} · Verified</small></button>):<p>No matching verified providers.</p>}</div>}
        {selected&&<div className="space-y-3 border-t border-[#D5E1EB] pt-4">
          <h3 className="font-bold">Available times at {selected.location.name}</h3>
          <p className="text-xs text-[#64748B]">Pakistan time (PKT)</p>
          <LoadMessage state={slots} label="available times" retry={()=>setSlotsRefresh(n=>n+1)}/>
          {slots.kind==="ready"&&<fieldset className="grid gap-2 sm:grid-cols-2"><legend className="sr-only">Select an appointment time</legend>{slots.value.length?slots.value.map(s=><label key={s.id} className="flex items-center gap-2 rounded-lg border border-[#D5E1EB] p-3 text-sm"><input type="radio" name="appointment-slot" checked={slotId===s.id} onChange={()=>setSlotId(s.id)}/>{bookingTime.format(new Date(s.startsAt))}</label>):<p>No available times. Choose another provider or refresh.</p>}</fieldset>}
          <button className={button} onClick={()=>{setSlotId("");setSlotsRefresh(n=>n+1);}}>Refresh times</button>
          <label className="block text-sm font-semibold">Visit type<select className={field} value={visitType} onChange={e=>setVisitType(e.target.value)}>{["Consultation","Follow-up","Review","Other"].map(v=><option key={v}>{v}</option>)}</select></label>
          <label className="block text-sm font-semibold">Purpose of visit<textarea className={field} rows={3} maxLength={1000} value={purpose} onChange={e=>setPurpose(e.target.value)} required /></label>
          <button className={primary} disabled={!chosen||list.kind!=="ready"||!validBooking(visitType,purpose)} onClick={()=>{setError("");setStep("confirm");}}>Review booking</button>
        </div>}
      </div>:selected&&chosen&&<div className="space-y-3"><dl className="space-y-2 rounded-lg bg-[#F8FAFC] p-4 text-sm"><dt className="font-semibold">Care provider</dt><dd>{selected.name} · {selected.location.name}</dd><dt className="font-semibold">Date and time</dt><dd>{bookingTime.format(new Date(chosen.startsAt))} PKT</dd><dt className="font-semibold">Visit type</dt><dd>{visitType}</dd><dt className="font-semibold">Purpose</dt><dd className="break-words">{purpose}</dd></dl><p className="text-sm">Patients can cancel up to two hours before the appointment.</p><div className="flex gap-2"><button className={button} disabled={busy} onClick={()=>setStep("choose")}>Back</button><button className={primary} disabled={busy||list.kind!=="ready"} onClick={()=>void confirm()}>{busy?"Booking…":"Confirm booking"}</button></div></div>}
    </section>}
    <LoadMessage state={list} label="appointments" retry={refreshList}/>
    {list.kind==="ready"&&<>{table("Upcoming appointments",groups.upcoming)}{table("Past appointments",groups.history)}<button className={button} disabled={busy||!!rescheduling} onClick={refreshList}>Refresh appointments</button></>}
    {rescheduling&&<section className={panel} aria-label="Reschedule appointment">
      <h2 className="text-lg font-bold">Reschedule appointment</h2>
      <p className="my-2 text-sm">{providerLabel(rescheduling)} · Current time: {bookingTime.format(new Date(rescheduling.startsAt))} PKT</p>
      <p className="mb-3 text-sm text-[#64748B]">Your original appointment stays confirmed until the new time is successfully booked.</p>
      <LoadMessage state={replacementSlots} label="replacement times" retry={()=>setReplacementRefresh(n=>n+1)}/>
      {replacementSlots.kind==="ready"&&<fieldset className="grid gap-2 sm:grid-cols-2"><legend className="font-semibold mb-2">Choose a new time (PKT)</legend>{replacementSlots.value.length?replacementSlots.value.map(s=><label key={s.id} className="flex items-center gap-2 rounded-lg border border-[#D5E1EB] p-3 text-sm"><input type="radio" name="replacement-slot" disabled={busy} checked={replacementId===s.id} onChange={()=>setReplacementId(s.id)}/>{bookingTime.format(new Date(s.startsAt))}</label>):<p>No other available times with this care provider.</p>}</fieldset>}
      <div className="mt-4 flex flex-wrap gap-2">
        <button className={button} disabled={busy} onClick={()=>setRescheduling(undefined)}>Keep original time</button>
        <button className={button} disabled={busy} onClick={()=>setReplacementRefresh(n=>n+1)}>Refresh times</button>
        <button className={primary} disabled={busy||!replacementId||replacementSlots.kind!=="ready"||list.kind!=="ready"||!canCancel(rescheduling,new Date())} onClick={()=>void reschedule()}>{busy?"Rescheduling…":"Confirm new time"}</button>
      </div>
    </section>}
    {cancelRow&&<section className={panel}><h2 className="font-bold">Cancel appointment</h2><p className="my-2 text-sm">{bookingTime.format(new Date(cancelRow.startsAt))} · {providerLabel(cancelRow)}</p>
      <label className="block text-sm font-semibold">Cancellation reason<textarea className={field} maxLength={1000} rows={3} value={reason} disabled={busy} onChange={e=>setReason(e.target.value)}/></label>
      <div className="mt-3 flex gap-2"><button className={button} disabled={busy} onClick={()=>{setCancelling(undefined);setReason("");}}>Keep appointment</button><button className={primary} disabled={busy||!reason.trim()||!canCancel(cancelRow,new Date())} onClick={()=>void cancel()}>{busy?"Cancelling…":"Confirm cancellation"}</button></div>
    </section>}
  </section>;
}
