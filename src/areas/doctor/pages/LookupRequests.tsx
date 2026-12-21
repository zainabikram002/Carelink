import * as React from "react";
import { Clock3, LockKeyhole, Search, RefreshCw } from "lucide-react";
import { canEnterLookup,validLookup } from "../lookup";
import type { LookupPort,LookupRow } from "../lookup";
const panel="rounded-xl border border-[#D5E1EB] bg-white p-5";
const button="rounded-lg border border-[#D5E1EB] px-3 py-2 text-sm font-semibold text-[#0F2744] hover:bg-[#DBEAFE] disabled:opacity-50";
const input="w-full rounded-lg border border-[#D5E1EB] p-3";
export function LookupRequests({api,workspace,open,mode}:{api:LookupPort;workspace:string;open:(id:string)=>void;mode:"mock"|"supabase"}){
  const [rows,setRows]=React.useState<LookupRow[]>();
  const [id,setId]=React.useState("");
  const [reason,setReason]=React.useState("");
  const [busy,setBusy]=React.useState(false);
  const [notice,setNotice]=React.useState("");
  const [error,setError]=React.useState("");
  const [now,setNow]=React.useState(Date.now());
  const live=React.useRef(true);
  const guard=React.useRef(false);
  const sync=React.useCallback(async()=>{const data=await api.list();if(live.current){setRows(data);setNow(Date.now());}},[api]);
  React.useEffect(()=>{live.current=true;void sync().catch(()=>{if(live.current)setError("Lookup requests could not be loaded.");});const t=window.setInterval(()=>{setNow(Date.now());if(!guard.current)void sync().catch(()=>{if(live.current)setRows(undefined);});},15000);return()=>{live.current=false;clearInterval(t);};},[sync]);
  async function run(action:()=>Promise<void>){
    if(guard.current)return;
    guard.current=true;setBusy(true);setNotice("");setError("");
    try{await action();}catch{if(live.current)setError("Request could not be confirmed. Refresh the list before retrying.");}
    finally{guard.current=false;if(live.current)setBusy(false);}
  }
  return <section className="space-y-5 text-[#0F2744]">
    <header><h1 className="text-2xl font-bold">Lookup requests</h1><p className="text-sm text-[#526679]">Request access for a patient outside your active appointment sessions.</p></header>
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <form className={panel+" space-y-3"} onSubmit={e=>{e.preventDefault();if(validLookup(id,reason))void run(async()=>{await api.request(id,reason);if(live.current){setId("");setReason("");setNotice("Request submitted. No records are available until approval.");}await sync();});}}>
        <h2 className="flex items-center gap-2 font-bold"><Search size={18}/>Request patient access</h2>
        <label className="block text-sm font-semibold">CareLink ID<input className={input} autoComplete="off" maxLength={80} value={id} onChange={e=>setId(e.target.value)} required/></label>
        <label className="block text-sm font-semibold">Specific reason (at least 20 characters)<textarea className={input} rows={4} maxLength={1000} value={reason} onChange={e=>setReason(e.target.value)} required/></label>
        <button className={button+" bg-[#0F2744] !text-white"} disabled={busy||!validLookup(id,reason)}>Submit access request</button>
      </form>
      <section className={panel+" space-y-3"}><h2 className="flex items-center gap-2 font-bold"><LockKeyhole size={18}/>How access works</h2><p className="text-sm">Your request is reviewed for {workspace}. Only the responsible administrator can approve it.</p><p className="text-sm">Approved access is one-use, shared records only, for up to 24 hours. Leaving or inactivity ends the session.</p>{mode==="mock"&&<p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Fictional preview: new requests remain pending until admin integration. An explicitly seeded approved example can demonstrate access; it is not approval of your new request.</p>}</section>
    </div>
    {notice&&<p role="status" className="rounded-lg bg-[#E5EFFB] p-3">{notice}</p>}{error&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-red-800">{error}</p>}
    <section className={panel}><div className="flex items-center justify-between gap-2"><h2 className="flex items-center gap-2 font-bold"><Clock3 size={18}/>My requests</h2><button className={button} disabled={busy} onClick={()=>void run(sync)}><RefreshCw size={16} className="inline"/> Refresh</button></div>
      {rows===undefined?<p className="mt-4 text-sm">Request list unavailable or loading.</p>:!rows.length?<p className="mt-4 text-sm">No lookup requests.</p>:rows.map(r=><article key={r.id} className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[#D5E1EB] pt-3"><div className="min-w-0"><strong>{r.maskedRef}</strong><p className="break-words text-sm text-[#526679]">{r.reason}</p><small>{new Date(r.createdAt).toLocaleString("en-PK",{timeZone:"Asia/Karachi"})}</small></div><div className="flex items-center gap-2"><span className="rounded-full bg-[#EEF2F6] px-3 py-1 text-xs font-bold capitalize">{r.status==="approved"&&!canEnterLookup(r,now)?"Expired":r.status}</span>{canEnterLookup(r,now)&&<button className={button} disabled={busy} onClick={()=>void run(async()=>{const result=await api.enter(r.id);if(live.current)open(result.sessionId);})}>Open approved access</button>}</div></article>)}
    </section>
  </section>;
}
