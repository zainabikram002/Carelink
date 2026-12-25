import { Bell, Check, ChevronRight, RefreshCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { VisitSummary } from "../schedule";
import type { DoctorNotification, DoctorNotificationPort } from "../notifications";
import { unreadCount, validateDoctorNotifications } from "../notifications";
const card="rounded-xl border border-[#DDE3EA] bg-white";
const button="inline-flex items-center justify-center gap-2 rounded-[7px] border border-[#D5E1EB] bg-white px-3 py-2 text-sm font-semibold text-[#0F2744] hover:bg-[#E5EFFB] focus-visible:outline-2 focus-visible:outline-[#719AC3] disabled:opacity-50";
const time=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Karachi",dateStyle:"medium",timeStyle:"short"});

export type NotificationState={kind:"loading"|"error"}|{kind:"ready";rows:DoctorNotification[]};

// One scoped read for header and screen. Polling fallback until A supplies a
// Realtime invalidation signal. No stale context is carried over on remount.
export function useDoctorNotifications(port:DoctorNotificationPort|undefined,contextKey:string,refreshKey=0){
  const [internal,setInternal]=useState<{key:string;port:DoctorNotificationPort|undefined;state:NotificationState}>({key:contextKey,port,state:{kind:"loading"}});
  const [version,setVersion]=useState(0);
  useEffect(()=>{
    if(!port)return;
    let live=true,seq=0;
    async function read(){
      const current=++seq;
      if(!navigator.onLine){setInternal({key:contextKey,port,state:{kind:"error"}});return;}
      try{
        const rows=validateDoctorNotifications(await port!.list());
        if(live&&current===seq)setInternal({key:contextKey,port,state:{kind:"ready",rows}});
      }catch{if(live&&current===seq)setInternal({key:contextKey,port,state:{kind:"error"}});}
    }
    void read();
    const timer=window.setInterval(()=>{if(document.visibilityState==="visible")void read();},15000);
    function onFocus(){void read();}
    function onOffline(){++seq;setInternal({key:contextKey,port,state:{kind:"error"}});}
    window.addEventListener("offline",onOffline);
    window.addEventListener("online",onFocus);
    window.addEventListener("focus",onFocus);
    return()=>{live=false;clearInterval(timer);window.removeEventListener("focus",onFocus);window.removeEventListener("offline",onOffline);window.removeEventListener("online",onFocus);};
  },[port,contextKey,version,refreshKey]);
  const state:NotificationState=!port?{kind:"error"}:internal.key===contextKey&&internal.port===port?internal.state:{kind:"loading"};
  return {state,refresh:()=>setVersion(v=>v+1)};
}
export function DoctorNotificationBell({state,onOpen}:{state:NotificationState;onOpen:()=>void}){
  const count=state.kind==="ready"?unreadCount(state.rows):0;
  return <button type="button" aria-label={count?("Open notifications ("+count+" unread)"):"Open notifications"} title="Notifications" onClick={onOpen}
    className={button+" relative h-10 w-10 !p-0"}>
    <Bell size={19} strokeWidth={1.8} aria-hidden="true"/>
    {count>0&&<span className="absolute -right-1 -top-1 min-w-[19px] rounded-full bg-[#1F5B83] px-1 py-0.5 text-center text-[10px] font-bold text-white">{count>99?"99+":count}</span>}
  </button>;
}
export function DoctorNotifications({state,port,refresh,openSchedule,openItem,visits=[]}:{state:NotificationState;port:DoctorNotificationPort;refresh:()=>void;openSchedule:(id?:string)=>void;visits?:readonly VisitSummary[];openItem?:(row:DoctorNotification)=>void}){
  const [selected,setSelected]=useState<string>();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [unreadOnly,setUnreadOnly]=useState(false);
  const live=useRef(true),lock=useRef(false);
  useEffect(()=>{live.current=true;return()=>{live.current=false;};},[]);
  const rows=state.kind==="ready"?state.rows:[];
  const chosen=rows.find(r=>r.id===selected);
  const visible=rows.filter(r=>!unreadOnly||!r.readAt||r.id===selected);
  const visit=chosen?.entityType==="appointment"?visits.find(v=>v.id===chosen.entityId):undefined;
  async function action(id?:string){
    if(lock.current)return;
    lock.current=true;setBusy(true);setError("");
    try{
      if(id)await port.markNotificationRead(id);else await port.markAllNotificationsRead();
      if(live.current)refresh();
    }catch{if(live.current)setError("Could not confirm the update. Refresh your inbox and try again.");}
    finally{lock.current=false;if(live.current)setBusy(false);}
  }
  return <section className="space-y-4 text-[#0F2744]">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="text-[28px] font-extrabold tracking-tight">Notifications</h1><p className="mt-1 text-sm text-[#526679]">Appointment updates for your current workplace.</p></div>
      <button className={button} disabled={busy||state.kind!=="ready"||unreadCount(rows)===0} onClick={()=>void action()}><Check size={16} aria-hidden="true"/> Mark all read</button>
    </header>
    {error&&<p role="alert" className={card+" p-3 text-sm text-red-800"}>{error}</p>}
    <section className={card+" overflow-hidden"} aria-label="Notification inbox">
      <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-4"><h2 className="font-bold text-lg">Inbox{state.kind==="ready"&&unreadCount(rows)>0?" · "+unreadCount(rows)+" unread":""}</h2><div className="flex flex-wrap gap-2"><button className={button} aria-pressed={unreadOnly} onClick={()=>setUnreadOnly(v=>!v)}>{unreadOnly?"Unread only":"All notifications"}</button><button className={button} aria-label="Refresh notifications" onClick={refresh}><RefreshCw size={15} aria-hidden="true"/></button></div></div>
      {state.kind==="loading"?<p role="status" className="border-t border-[#DDE3EA] p-5 text-sm text-[#526679]">Loading notifications…</p>:state.kind==="error"?<p role="alert" className="border-t border-[#DDE3EA] p-5 text-sm">Unable to load notifications. <button className={button} onClick={refresh}>Retry</button></p>:
      (!visible.length?<p className="border-t border-[#DDE3EA] p-5 text-sm text-[#526679]">{unreadOnly?"No unread notifications.":"No notifications yet."}</p>:visible.map(r=><article key={r.id} className="border-t border-[#DDE3EA] px-5 py-4">
        <div className="flex flex-wrap items-center gap-3"><span aria-hidden="true" className={"h-2.5 w-2.5 rounded-full "+(!r.readAt?"bg-[#517C9C]":"bg-[#E2E8F0]")}/><div className="min-w-0 flex-1 break-words"><h3 className="font-bold">{r.title}</h3><p className="mt-1 text-sm text-[#526679]">{r.body}</p><p className="mt-1 text-xs text-[#526679]">{time.format(new Date(r.createdAt))} PKT · {r.readAt?"Read":"Unread"}</p></div><button className={button} disabled={busy} aria-expanded={selected===r.id} aria-label={"View "+r.title} onClick={()=>{setSelected(selected===r.id?undefined:r.id);if(!r.readAt)void action(r.id);}}>View <ChevronRight size={14} aria-hidden="true"/></button></div>
        {selected===r.id&&chosen&&<div className="mt-3 rounded-lg border border-[#DDE3EA] bg-[#F8FAFC] p-3 text-sm" aria-label="Notification details">
          {visit?<dl className="grid gap-2 sm:grid-cols-2"><div><dt className="text-[#526679]">Appointment time</dt><dd className="font-semibold">{time.format(new Date(visit.startsAt))} PKT</dd></div><div><dt className="text-[#526679]">Current appointment status</dt><dd className="font-semibold">{{booked:"Confirmed",cancelled:"Cancelled",completed:"Completed",no_show:"No-show"}[visit.status]}</dd></div></dl>:<p>{r.entityType==="appointment"?"Review the current appointment schedule. Appointment details may no longer be available.":"Open the related item if available."}</p>}
          {r.entityType==="appointment"?<button className={button+" mt-3"} onClick={()=>openSchedule(visit?.status==="booked"?visit.id:undefined)}>{visit?.status==="booked"?"View appointment":"View schedule"}</button>:openItem?<button className={button+" mt-3"} onClick={()=>openItem(r)}>Open related item</button>:null}
        </div>}
      </article>))}
    </section>
  </section>;
}
