import * as React from "react";
import type { Candidate, EmergencyCategory, EmergencyView, EmergencyOpenView, EmergencyRecordDetail, EmergencyRecord } from "../emergency";
import { validDeclaration, validJustification, emergencySeconds, permittedEmergencyRecords, validPrivateStep, validOutcomeNote, confirmEmergencyView, loadAuthorizedEmergencyDetail, checkedEmergencyDetail } from "../emergency";
import type { EmergencyPort } from "../backend/emergency-port";
import type { AttachmentPort } from "../backend/report-file-port";
import { AttachmentViewer } from "./ReportFilePreview";
import { EmergencyRequestError } from "../backend/emergency-port";
const panel="rounded-xl border border-[#D5E1EB] bg-white p-5";
const field="w-full rounded-[7px] border border-[#D5E1EB] p-2.5 text-sm focus-visible:outline-2 focus-visible:outline-[#719AC3]";
const button="rounded-[7px] border border-[#D5E1EB] px-3 py-2 text-sm font-semibold text-[#0F2744] hover:bg-[#DBEAFE] disabled:opacity-50";
const primary=button+" bg-[#0F2744] !text-white hover:!bg-[#142C40]";
type Props={api:EmergencyPort;contextKey:string;workplaceId:string;workplace:string;eligible:boolean;
  privateCategories:string[];mode:"mock"|"supabase";scanQr?:()=>Promise<string>;recoverSession:()=>void;openRecord?:(sessionId:string,recordId:string)=>void;loadRecord?:(sessionId:string,recordId:string)=>Promise<unknown>;reportFiles?:(view:EmergencyOpenView)=>AttachmentPort<EmergencyRecord>;
  // A supplies current active/closed event for recovery or post-session outcome.
  existing?:{sessionId:string;patientRef?:string}};
const categoryOptions:[EmergencyCategory,string][]=[["unconscious","Unconscious"],["critical_trauma","Critical trauma"],["cannot_communicate","Cannot communicate"],["other","Other"]];
export function EmergencyAccess(props:Props){
  if(!props.eligible)return <p role="alert">Emergency access requires an active, verified doctor workplace.</p>;
  return <Workspace key={JSON.stringify([props.contextKey,props.workplaceId,props.existing?.sessionId])} {...props}/>;
}
function Workspace({api,workplaceId,workplace,privateCategories,mode,scanQr,recoverSession,openRecord,loadRecord,reportFiles,existing}:Props){
  const [method,setMethod]=React.useState<"id"|"qr">("id");
  const [entry,setEntry]=React.useState("");
  const [recoverEntry,setRecoverEntry]=React.useState("");
  const [confirmedPhone,setConfirmedPhone]=React.useState("");
  const [candidate,setCandidate]=React.useState<Candidate>();
  const [confirmed,setConfirmed]=React.useState(false);
  const [category,setCategory]=React.useState<EmergencyCategory|"">("");
  const [reason,setReason]=React.useState("");
  const [ack,setAck]=React.useState(false);
  const [session,setSession]=React.useState<{sessionId:string;patientRef?:string}|undefined>(existing);
  const [view,setView]=React.useState<EmergencyView>();
  const [busy,setBusy]=React.useState(false);
  const [recover,setRecover]=React.useState(false);
  const [error,setError]=React.useState("");
  const [advance,setAdvance]=React.useState<"shared"|"private">();
  const [justification,setJustification]=React.useState("");
  const [privateCategory,setPrivateCategory]=React.useState("");
  const [detail,setDetail]=React.useState<EmergencyRecordDetail>();
  const [note,setNote]=React.useState("");
  const [now,setNow]=React.useState(Date.now());
  const lock=React.useRef(false),live=React.useRef(true);
  const deadline=React.useRef<{sessionId:string;expiresAt:number}>();
  React.useEffect(()=>{live.current=true;const timer=window.setInterval(()=>setNow(Date.now()),1000);return()=>{live.current=false;window.clearInterval(timer);};},[]);
  const validateView=React.useCallback((raw:EmergencyView,s:{sessionId:string;patientRef:string})=>{
    const original=deadline.current?.sessionId===s.sessionId?deadline.current.expiresAt:undefined;
    try{
      const v=confirmEmergencyView(raw,{...s,workplaceId},Date.now(),original);
      if(v.status==="active")deadline.current={sessionId:s.sessionId,expiresAt:Date.parse(v.expiresAt)};
      return v;
    }catch{throw new EmergencyRequestError("Session unavailable or expired. Check current access.");}
  },[workplaceId]);
  async function load(s:{sessionId:string;patientRef?:string}){
    setView(undefined);setDetail(undefined);
    const v=await api.recover(s.sessionId);
    if(v.status==="active"){
      if(!v.patientRef||s.patientRef&&v.patientRef!==s.patientRef)throw new EmergencyRequestError("Session identity could not be confirmed.");
      const confirmed={sessionId:s.sessionId,patientRef:v.patientRef};
      const checked=validateView(v,confirmed);
      if(live.current){setSession(confirmed);setNow(Date.now());setView(checked);}
    }else if(v.sessionId!==s.sessionId||v.workplaceId!==workplaceId)throw new EmergencyRequestError("Session context could not be confirmed.");
    else if(live.current){setSession({sessionId:s.sessionId});setNow(Date.now());setView(v);}
  }
  const existingSessionId=existing?.sessionId,existingPatientRef=existing?.patientRef;
  React.useEffect(()=>{
    if(!existingSessionId||!existingPatientRef)return;
    const scoped={sessionId:existingSessionId,patientRef:existingPatientRef};
    let current=true;
    setBusy(true);
    void api.recover(scoped.sessionId).then(v=>{
      if(v.status==="active"){
        if(!v.patientRef||scoped.patientRef&&v.patientRef!==scoped.patientRef)throw new EmergencyRequestError("Session identity could not be confirmed.");
        const bound={sessionId:scoped.sessionId,patientRef:v.patientRef};
        const checked=validateView(v,bound);
        if(current){setSession(bound);setNow(Date.now());setView(checked);}
      }else if(v.sessionId!==scoped.sessionId||v.workplaceId!==workplaceId)throw new EmergencyRequestError("Session context could not be confirmed.");
      else if(current){setSession({sessionId:scoped.sessionId});setNow(Date.now());setView(v);}
    }).catch(()=>{if(current){setError("Unable to recover current emergency access.");setRecover(true);}}).finally(()=>{if(current)setBusy(false);});
    return()=>{current=false;};
  },[api,existingSessionId,existingPatientRef,validateView,workplaceId]);
  const seconds=view?.status==="active"&&session?.patientRef?emergencySeconds(view,{sessionId:session.sessionId,patientRef:session.patientRef,workplaceId},now):0;
  React.useEffect(()=>{
    if(view?.status==="active"&&!seconds){setView(undefined);setDetail(undefined);setAdvance(undefined);setError("Access expired. Refresh the session for its closure status.");setRecover(true);}
  },[view?.status,seconds,workplaceId]);
  React.useEffect(()=>{
    if(!session?.patientRef||view?.status!=="active")return;
    let current=true;let pending=false;
    const check=async()=>{if(!current||lock.current||pending)return;pending=true;
      try{const scoped={sessionId:session.sessionId,patientRef:session.patientRef!};const fresh=validateView(await api.load(scoped.sessionId),scoped);if(current&&!lock.current){setView(fresh);setDetail(old=>old&&fresh.status==="active"?(()=>{try{return checkedEmergencyDetail(old,fresh,old.record.id,Date.now());}catch{return undefined;}})():undefined);}}
      catch{if(current&&!lock.current){setView(undefined);setDetail(undefined);setError("Access could not be confirmed. Refresh the session.");setRecover(true);}}
      finally{pending=false;}
    };
    const t=window.setInterval(()=>void check(),5000);
    window.addEventListener("focus",check);
    return()=>{current=false;clearInterval(t);window.removeEventListener("focus",check);};
  },[api,session,view?.status,validateView]);
  async function viewRecord(v:EmergencyOpenView,id:string){
    setDetail(undefined);
    if(!loadRecord){
      if(mode==="mock")openRecord?.(v.sessionId,id);
      else setError("Authorized emergency record details are unavailable.");
      return;
    }
    await run(async()=>{
      const current=validateView(v,{sessionId:v.sessionId,patientRef:v.patientRef});
      if(current.status!=="active")throw Error("Access unavailable.");
      const result=await loadAuthorizedEmergencyDetail(current,id,s=>api.load(s),loadRecord);
      if(live.current){
        const fresh=validateView(result.view,{sessionId:v.sessionId,patientRef:v.patientRef});
        if(fresh.status!=="active")throw Error("Access unavailable.");
        setNow(Date.now());setView(fresh);setDetail(checkedEmergencyDetail(result.detail,fresh,id,Date.now()));
      }
    },true);
  }

  function resetIdentity(){setCandidate(undefined);setConfirmed(false);setEntry("");setConfirmedPhone("");setCategory("");setReason("");setAck(false);}
  async function run(work:()=>Promise<void>,mutation=false){
    if(lock.current||busy)return;
    lock.current=true;setBusy(true);setError("");
    try{await work();}catch(e){if(live.current){
      setError(e instanceof EmergencyRequestError?e.message:"Unable to confirm the request. Check current access.");
      if(mutation){setView(undefined);setDetail(undefined);setAdvance(undefined);setRecover(true);}
    }}finally{lock.current=false;if(live.current)setBusy(false);}
  }
  async function match(token?:string){
    setCandidate(undefined);setConfirmed(false);setCategory("");setReason("");setAck(false);
    await run(async()=>{const value=token??entry;let found:Candidate;
      if(method==="qr"||token)found=await api.resolveQr(value);
      else {
        const phone=confirmedPhone.trim();
        try{found=await api.matchCareLinkId(value,phone);}finally{setConfirmedPhone("");}
      }
      if(live.current){setCandidate(found);setEntry("");}});
  }
  async function declare(){
    if(!candidate||!category||!validDeclaration(candidate,confirmed,category,reason,ack)||recover)return;
    await run(async()=>{const result=await api.open({patientRef:candidate.patientRef,category,reason:reason.trim(),acknowledged:true});
      if(!live.current)return;
      const s={sessionId:result.sessionId,patientRef:result.patientRef};setSession(s);resetIdentity();await load(s);
    },true);
  }
  async function updateScope(v:EmergencyOpenView){
    if(!session?.patientRef||!emergencySeconds(v,{sessionId:session.sessionId,patientRef:session.patientRef,workplaceId},Date.now())||!advance||!validJustification(justification))return;
    if(advance==="shared"&&v.level!=="summary"||advance==="private"&&!validPrivateStep(v,privateCategory,privateCategories,justification))return;
    const step=advance;
    await run(async()=>{
      setView(undefined);setDetail(undefined);setAdvance(undefined);
      if(step==="shared")await api.expandShared(session.sessionId,justification);
      else await api.expandPrivate(session.sessionId,privateCategory,justification);
      if(!live.current)return;
      setJustification("");setPrivateCategory("");await load(session);
    },true);
  }
  return <section className="space-y-5 text-[#142C40]">
    <header><h1 className="text-2xl font-bold text-[#0F2744]">Emergency access</h1><p className="text-sm text-[#64748B]">Limited, audited access at {workplace}.</p>{mode==="mock"&&<small>Fictional demo only</small>}</header>
    {error&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-red-900">{error}</p>}
    {recover&&<section className={panel}><p>Check the actual session status before continuing. Do not submit another declaration.</p>{!session&&<div className="mt-3 space-y-2"><label className="block text-sm font-semibold">Session reference<input className={field} value={recoverEntry} autoComplete="off" onChange={e=>setRecoverEntry(e.target.value)}/></label><button className={button} disabled={busy||!recoverEntry.trim()} onClick={()=>void run(async()=>{await load({sessionId:recoverEntry.trim()});setRecoverEntry("");setRecover(false);},true)}>Try recovery again</button></div>}<div className="mt-3 flex flex-wrap gap-2">{session&&<button className={button} disabled={busy} onClick={()=>void run(async()=>{await load(session);if(live.current)setRecover(false);},true)}>Refresh session status</button>}<button className={button} disabled={busy} onClick={recoverSession}>Return to active access</button></div></section>}
    {!session&&!recover&&<section className={panel+" space-y-4"}>
      <section className="space-y-2 border-b border-[#D5E1EB] pb-4">
        <h2 className="font-semibold">Recover an emergency session</h2>
        <label className="block text-sm font-semibold">Session reference<input className={field} value={recoverEntry} autoComplete="off" onChange={e=>setRecoverEntry(e.target.value)}/></label>
        <button className={button} disabled={busy||!recoverEntry.trim()} onClick={()=>void run(async()=>{const id=recoverEntry.trim();await load({sessionId:id});setRecoverEntry("");setRecover(false);},true)}>Check session status</button>
      </section>
      <h2 className="text-lg font-bold">Identify patient</h2>
      <p className="text-sm">Confirm the patient by CareLink ID or health card. No records open until the emergency declaration is accepted.</p>
      <fieldset disabled={busy} className="space-y-3">
        <div className="flex gap-2"><button className={button} aria-pressed={method==="id"} onClick={()=>{setMethod("id");resetIdentity();}}>CareLink ID</button><button className={button} aria-pressed={method==="qr"} onClick={()=>{setMethod("qr");resetIdentity();}}>Health card QR</button></div>
        <label className="block text-sm font-semibold">{method==="id"?"CareLink ID":"QR token"}<input className={field} value={entry} autoComplete="off" maxLength={method==="id"?80:2048} onChange={e=>{setEntry(e.target.value);setCandidate(undefined);setConfirmed(false);setCategory("");setReason("");setAck(false);}}/></label>
        {method==="id"&&<label className="block text-sm font-semibold">Patient phone confirmed for this emergency<input className={field} type="tel" autoComplete="off" value={confirmedPhone} maxLength={16} onChange={e=>setConfirmedPhone(e.target.value)}/><span className="mt-1 block text-xs font-normal text-[#64748B]">Used only for server identity matching and discarded immediately.</span></label>}
        <div className="flex gap-2"><button className={button} disabled={!entry.trim()||method==="id"&&!confirmedPhone.trim()} onClick={()=>void match()}>Confirm patient reference</button>
        {method==="qr"&&scanQr&&<button className={button} onClick={()=>void run(async()=>{resetIdentity();const token=await scanQr();if(!live.current)return;const found=await api.resolveQr(token);if(live.current)setCandidate(found);})}>Scan QR</button>}</div>
        {candidate&&<div className="rounded-xl bg-[#F8FAFC] p-4"><p>Masked patient reference: <strong>{candidate.maskedRef}</strong></p><label className="mt-2 flex items-start gap-2 text-sm"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>I have confirmed this is the intended patient.</label></div>}
        {candidate&&confirmed&&<div className="space-y-3 border-t border-[#D5E1EB] pt-4"><h2 className="font-bold">Declare emergency</h2>
          <label className="block text-sm font-semibold">Reason category<select className={field} value={category} onChange={e=>setCategory(e.target.value as EmergencyCategory|"")}><option value="">Choose reason</option>{categoryOptions.map(([k,label])=><option key={k} value={k}>{label}</option>)}</select></label>
          <label className="block text-sm font-semibold">Clinical justification (minimum 20 characters)<textarea className={field} rows={4} maxLength={1000} value={reason} onChange={e=>setReason(e.target.value)}/></label>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={ack} onChange={e=>setAck(e.target.checked)}/>I understand this access is logged, the patient is notified and CareLink reviews it.</label>
          <button className={primary} disabled={!validDeclaration(candidate,confirmed,category,reason,ack)} onClick={()=>void declare()}>Open emergency summary</button>
        </div>}
      </fieldset>
    </section>}
    {!recover&&view?.status==="active"&&seconds>0&&<section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 p-4"><div><strong>Emergency access · {view.maskedRef}</strong><p role="timer">{Math.floor(seconds/60)}m {seconds%60}s remaining</p><p className="text-sm">{view.level==="summary"?"Emergency summary only":view.level==="shared"?"Shared records unlocked":"Authorized private category unlocked"}</p></div><button className={button} disabled={busy} onClick={()=>void run(async()=>{setView(undefined);setDetail(undefined);setAdvance(undefined);await api.end(view.sessionId);if(live.current&&session)await load(session);},true)}>End access</button></div>
      <section className={panel}><h2 className="mb-3 text-lg font-bold">Emergency summary</h2><dl className="grid gap-3 sm:grid-cols-2">{[
        ["Blood group",view.summary.bloodGroup],["Allergies",view.summary.allergies.join(", ")],["Chronic conditions",view.summary.chronicConditions.join(", ")],["Current medications",view.summary.currentMedications.join(", ")],["Implants or devices",view.summary.implants.join(", ")],["Organ donor",view.summary.organDonor],["Emergency contact",view.summary.emergencyContact],["Recent shared diagnoses",view.summary.recentSharedDiagnoses.slice(0,3).join(", ")]
      ].map(([label,value])=><div className="rounded-lg bg-[#F8FAFC] p-3" key={label}><dt className="text-xs font-semibold text-[#64748B]">{label}</dt><dd>{value||"Not provided"}</dd></div>)}</dl></section>
      {view.level!=="summary"&&<section className={panel}><h2 className="mb-3 font-bold">Authorized records</h2>{permittedEmergencyRecords(view).length?permittedEmergencyRecords(view).map(r=><div key={r.id} className="flex flex-wrap justify-between gap-2 border-t border-[#D5E1EB] py-3"><div>{r.title}<small className="block">{r.date} · {r.visibility}</small></div><button className={button} disabled={busy} onClick={()=>{if(session?.patientRef&&emergencySeconds(view,{sessionId:session.sessionId,patientRef:session.patientRef,workplaceId},Date.now()))void viewRecord(view,r.id);}}>View</button></div>):<p>No authorized records.</p>}{detail&&permittedEmergencyRecords(view).some(r=>r.id===detail.record.id)&&<section role="region" aria-label="Emergency record detail" className="mt-4 rounded-lg border border-[#D5E1EB] bg-[#F8FAFC] p-4 space-y-2"><div className="flex items-center justify-between"><h3 className="font-bold">{detail.record.title}</h3><button className={button} onClick={()=>setDetail(undefined)}>Close record</button></div>{detail.facts.length?detail.facts.map((fact,i)=><p key={i} className="break-words whitespace-pre-wrap text-sm">{fact}</p>):<p>No recorded details available.</p>}{reportFiles&&["lab","upload","imaging"].includes(detail.record.category)?<AttachmentViewer key={view.sessionId+":"+detail.record.id} record={detail.record} port={reportFiles(view)} expiresAt={view.expiresAt} authorized={seconds>0} mode={mode}/>:<p className="text-xs text-[#526679]">Read only. Original attachment access requires the protected emergency file service.</p>}</section>}</section>}
      {view.level!=="private"&&<section className={panel+" space-y-3"}><h2 className="font-bold">Need additional access?</h2>
        {!advance?<button className={button} disabled={busy||view.level==="shared"&&!privateCategories.length} onClick={()=>{setAdvance(view.level==="summary"?"shared":"private");setJustification("");setPrivateCategory("");}}>{view.level==="summary"?"Request shared records":"Request a private category"}</button>:<>
          <p className="text-sm">{advance==="shared"?"A second justification is required and audited.":"A separate justification, category and reauthentication are required. Only that category may be opened."}</p>
          {advance==="private"&&<label className="block text-sm font-semibold">Private record category<select className={field} value={privateCategory} disabled={busy} onChange={e=>setPrivateCategory(e.target.value)}><option value="">Select category</option>{privateCategories.map(c=><option key={c}>{c}</option>)}</select></label>}
          <label className="block text-sm font-semibold">Additional justification<textarea className={field} rows={4} maxLength={1000} disabled={busy} value={justification} onChange={e=>setJustification(e.target.value)}/></label>
          <button className={primary} disabled={busy||!validJustification(justification)||advance==="private"&&!validPrivateStep(view,privateCategory,privateCategories,justification)} onClick={()=>void updateScope(view)}>{advance==="private"?"Reauthenticate and request":"Request shared access"}</button>{" "}<button className={button} disabled={busy} onClick={()=>{setAdvance(undefined);setJustification("");setPrivateCategory("");}}>Cancel</button>
        </>}
      </section>}
    </section>}
    {!recover&&view?.status==="closed"&&<section className={panel+" space-y-3"}>
      <h2 className="font-bold">Emergency session ended</h2><p>No patient records are visible. The emergency event remains subject to review.</p>
      {view.noteStatus==="submitted"?<p role="status">Outcome note submitted.</p>:
        view.noteStatus==="overdue"||Date.parse(view.noteDueAt)<=now?<p role="alert">Outcome note overdue. The submission window has closed.</p>:<>
        <p className="text-sm">Submit the outcome note within 24 hours of closing.</p>
        <label className="block text-sm font-semibold">Outcome note<textarea className={field} disabled={busy} rows={4} maxLength={1000} value={note} onChange={e=>setNote(e.target.value)}/></label>
        <button className={primary} disabled={busy||!validOutcomeNote(note)} onClick={()=>void run(async()=>{if(Date.parse(view.noteDueAt)<=Date.now())throw new EmergencyRequestError("The outcome submission window has closed.");await api.outcome(view.eventId,note);if(live.current&&session){setNote("");await load(session);}},true)}>Submit outcome note</button>
      </>}
      <button className={button} disabled={busy} onClick={recoverSession}>Return to workspace</button>
    </section>}
    {busy&&<p role="status">Working…</p>}
  </section>;
}
