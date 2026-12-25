import * as React from "react";
import type { ClinicApplication, DoctorProfile as Profile, HospitalChoice, WorkplaceRequest } from "../onboarding";
import { eligibleAffiliationHospitals, hasClinicRegistration, requestActions, validClinic } from "../onboarding";
import type { DoctorProfilePort } from "../backend/onboarding-port";
import { ProfileRequestError } from "../backend/onboarding-port";

const panel="rounded-xl border border-[#D5E1EB] bg-white p-5";
const field="w-full rounded-[7px] border border-[#D5E1EB] bg-white p-2.5 text-sm focus-visible:outline-2 focus-visible:outline-[#719AC3]";
const button="rounded-[7px] border border-[#D5E1EB] px-3 py-2 text-sm font-semibold text-[#0F2744] hover:bg-[#DBEAFE] focus-visible:outline-2 focus-visible:outline-[#719AC3] disabled:opacity-50";
const primary=button+" bg-[#0F2744] !text-white hover:!bg-[#142C40]";
const labels={pending:"Pending review",approved:"Approved",rejected:"Rejected",info_requested:"Information requested",withdrawn:"Withdrawn",suspended:"Suspended",ended:"Ended"};
type Props={api:DoctorProfilePort;contextKey:string;mode:"mock"|"supabase";view:"profile"|"clinic";onStatusChanged?:()=>void;
  // Optional C-owned clinic editor; parent supplies only for an authorized active clinic context.
  clinicAppointmentTimes?:React.ReactNode};
type Action={kind:"respond"|"withdraw"|"accept";request:WorkplaceRequest};
export function DoctorProfessionalProfile(props:Props){return <Workspace key={JSON.stringify([props.contextKey,props.mode,props.view])} {...props}/>;}
function Workspace({api,mode,view,onStatusChanged,clinicAppointmentTimes}:Props){
  const [profile,setProfile]=React.useState<Profile>();
  const [hospitals,setHospitals]=React.useState<HospitalChoice[]>();
  const [profileFailed,setProfileFailed]=React.useState(false);
  const [directoryFailed,setDirectoryFailed]=React.useState(false);
  const [refresh,setRefresh]=React.useState(0);
  const [directoryRefresh,setDirectoryRefresh]=React.useState(0);
  const [form,setForm]=React.useState<"affiliation"|"clinic">();
  const [hospital,setHospital]=React.useState("");
  const [department,setDepartment]=React.useState("");
  const [clinic,setClinic]=React.useState<ClinicApplication>({name:"",address:"",phone:""});
  const [action,setAction]=React.useState<Action>();
  const [info,setInfo]=React.useState("");
  const [busy,setBusy]=React.useState(false);
  const [notice,setNotice]=React.useState("");
  const [error,setError]=React.useState("");
  const lock=React.useRef(false);
  const live=React.useRef(true);
  React.useEffect(()=>{live.current=true;return()=>{live.current=false;};},[]);
  React.useEffect(()=>{
    let current=true;setProfile(undefined);setProfileFailed(false);
    void api.getProfile().then(p=>{if(current)setProfile(p);},()=>{if(current)setProfileFailed(true);});
    return()=>{current=false;};
  },[api,refresh]);
  React.useEffect(()=>{
    let current=true;setHospitals(undefined);setDirectoryFailed(false);
    void api.listHospitals().then(rows=>{if(current)setHospitals(rows);},()=>{if(current)setDirectoryFailed(true);});
    return()=>{current=false;};
  },[api,directoryRefresh]);
  function reset(){setForm(undefined);setAction(undefined);setInfo("");setDepartment("");setHospital("");setClinic({name:"",address:"",phone:""});}
  async function mutate(run:()=>Promise<void>){
    if(lock.current||!profile)return;
    lock.current=true;setBusy(true);setNotice("");setError("");
    try{
      await run();if(!live.current)return;
      reset();setNotice("Request submitted. Check its status in the list below.");setRefresh(n=>n+1);onStatusChanged?.();
    }catch(e){
      if(!live.current)return;
      reset();setError(e instanceof ProfileRequestError?e.message:"Could not confirm the request. Review current status before retrying.");setRefresh(n=>n+1);onStatusChanged?.();
    }finally{lock.current=false;if(live.current)setBusy(false);}
  }
  const availableHospitals=eligibleAffiliationHospitals(hospitals??[],profile?.requests??[]);
  const formHeading=React.useRef<HTMLHeadingElement>(null);
  React.useEffect(()=>{if(form==="affiliation")formHeading.current?.focus();},[form]);
  const filtered=profile?.requests.filter(r=>view==="clinic"?r.kind==="clinic":true)??[];
  return <section className="space-y-5 text-[#142C40]">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="text-2xl font-bold text-[#0F2744]">{view==="clinic"?"Private clinic":"Professional profile"}</h1><p className="text-sm text-[#64748B]">{view==="clinic"?"Optional: register a private practice under your existing doctor account.":"Review credentials and workplace requests."}</p>{mode==="mock"&&<small>Demo data · simulated review</small>}</div>
      {profile&&<button className={button} disabled={busy} onClick={()=>{reset();setRefresh(n=>n+1);onStatusChanged?.();}}>Refresh status</button>}
    </header>
    {notice&&<p role="status" className="rounded-lg bg-[#F0FDFA] p-3">{notice}</p>}
    {error&&<p role="alert" className="rounded-lg border border-red-200 p-3 text-red-800">{error}</p>}
    {!profile?(profileFailed?<p role="alert">Profile unavailable. <button className={button} onClick={()=>setRefresh(n=>n+1)}>Retry</button></p>:<p role="status">Loading professional profile…</p>):<>
      {profile.licenceStatus!=="approved"&&<div role="status" className="rounded-lg border border-[#D5E1EB] bg-[#F8FAFC] p-4"><strong>{profile.licenceStatus==="pending"?"Professional verification pending":"Professional verification: "+(profile.licenceStatus?labels[profile.licenceStatus]:"Not recorded")}</strong><p className="text-sm">Clinical privileges remain unavailable until required approvals are active.</p></div>}
      {!profile.accountActive&&<div role="alert" className={panel}>Account inactive. Requests and clinical access are unavailable.</div>}
      {view==="profile"&&<section className={panel}><h2 className="mb-3 text-lg font-bold">Professional identity</h2><dl className="grid gap-3 sm:grid-cols-2">{[
        ["Doctor",profile.fullName],["Qualification",profile.qualification],["Specialisation",profile.specialty],["Experience",profile.yearsExperience===null?"Not recorded":profile.yearsExperience+" years"],["Professional registration",profile.registrationNumber],["Professional email",profile.email],["Phone",profile.phone],["Professional verification",profile.licenceStatus?labels[profile.licenceStatus]:"Not recorded"]
      ].map(([k,v])=><div key={k} className="rounded-lg bg-[#F8FAFC] p-3"><dt className="text-xs text-[#64748B]">{k}</dt><dd className="mt-1 break-words font-semibold">{v??"Not recorded"}</dd></div>)}</dl></section>}
      <section className={panel}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-bold">{view==="clinic"?"Clinic applications":"Workplace affiliations and applications"}</h2>
          <button className={primary} disabled={busy||!profile.accountActive} aria-expanded={form===(view==="clinic"?"clinic":"affiliation")} onClick={()=>{reset();setForm(view==="clinic"?"clinic":"affiliation");setError("");setNotice("");}}>{view==="clinic"?"+ Register a clinic":"+ Request affiliation"}</button>
        </div>
        {form==="affiliation"&&<section className="mb-4 space-y-3 rounded-xl border border-[#D5E1EB] bg-[#F8FAFC] p-4" aria-label="Request hospital affiliation">
          <h3 ref={formHeading} tabIndex={-1} className="font-bold focus:outline-none">Request hospital affiliation</h3>
          <p className="text-sm text-[#526679]">Select a hospital and its department. Your request stays pending until that hospital reviews it.</p>
          {directoryFailed?<p role="alert">Hospital directory unavailable. <button className={button} onClick={()=>setDirectoryRefresh(n=>n+1)}>Retry</button></p>:!hospitals?<p role="status">Loading hospitals…</p>:availableHospitals.length?<label className="block text-sm font-semibold">Hospital<select aria-label="Hospital" className={field} value={hospital} onChange={e=>setHospital(e.target.value)} disabled={busy}><option value="">Choose hospital</option>{availableHospitals.map(h=><option key={h.id} value={h.id}>{h.name}</option>)}</select></label>:<p role="status">No additional eligible hospitals are available. Check your existing requests.</p>}
          {availableHospitals.length>0&&<label className="block text-sm font-semibold">Department<input className={field} disabled={busy} maxLength={120} value={department} onChange={e=>setDepartment(e.target.value)}/></label>}
          <div className="flex flex-wrap gap-2"><button className={button} disabled={busy} onClick={reset}>Close</button><button className={primary} disabled={busy||!profile.accountActive||!availableHospitals.some(h=>h.id===hospital)||!department.trim()} onClick={()=>void mutate(()=>api.submitAffiliation(hospital,department))}>{busy?"Submitting…":"Submit request"}</button></div>
        </section>}
        {view==="profile"&&!hasClinicRegistration(profile.requests)&&<div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#D5E1EB] bg-[#F8FAFC] p-4">
          <div><strong>Private clinic (optional)</strong><p className="mt-1 text-sm text-[#64748B]">Apply only if you operate an independent practice.</p></div>
          <button className={button} disabled={busy||!profile.accountActive} onClick={()=>{reset();setForm("clinic");setError("");setNotice("");}}>Register private clinic</button>
        </div>}
        {!filtered.length?<p>{view==="clinic"?"No private clinic registered. This is optional; you do not need a clinic to work at an approved hospital.":"No workplace requests yet."}</p>:filtered.map(r=>{const allowed=requestActions(r);return <div key={r.id} className="space-y-2 border-t border-[#D5E1EB] py-3">
          <div className="flex flex-wrap justify-between gap-2"><div><strong>{r.locationName}</strong><p className="text-xs text-[#64748B]">{r.kind==="clinic"?"Private clinic":"Hospital affiliation"}</p></div><span className="rounded-md bg-[#F8FAFC] px-2 py-1 text-sm font-semibold">{labels[r.status]}</span></div>
          {r.note&&<p className="break-words text-sm">Reviewer note: {r.note}</p>}
          <div className="flex flex-wrap gap-2">{(["respond","accept","withdraw"] as const).map(k=>allowed[k]&&<button key={k} className={button} disabled={busy||!profile.accountActive} onClick={()=>{reset();setAction({kind:k,request:r});setError("");setNotice("");}}>{k==="respond"?"Provide information":k==="accept"?"Accept invitation":"Withdraw request"}</button>)}</div>
        </div>;})}
        <p className="mt-2 text-sm text-[#64748B]">An approved workplace does not replace manual professional verification. Access is determined by the current server-authorized workplace.</p>
      </section>
      {view==="clinic"&&profile.accountActive&&profile.licenceStatus==="approved"&&filtered.some(r=>r.kind==="clinic"&&r.status==="approved")&&clinicAppointmentTimes}
      {form==="clinic"&&<section className={panel+" space-y-3"}><h2 className="font-bold">Register a private clinic</h2>
        <p className="text-sm">The clinic will require CareLink Admin approval. No clinical or booking privileges are granted by this form.</p>
        {(["name","address","phone"] as const).map(k=><label key={k} className="block text-sm font-semibold">{k==="name"?"Clinic name":k==="address"?"Clinic address":"Clinic phone"}<input className={field} disabled={busy} value={clinic[k]} maxLength={k==="address"?500:k==="name"?150:24} onChange={e=>setClinic(old=>({...old,[k]:e.target.value}))}/></label>)}
        <div className="flex gap-2"><button className={button} disabled={busy} onClick={reset}>Close</button><button className={primary} disabled={busy||!profile.accountActive||!validClinic(clinic)} onClick={()=>void mutate(()=>api.submitClinic(clinic))}>{busy?"Submitting…":"Submit application"}</button></div>
      </section>}
      {action&&<section className={panel+" space-y-3"}><h2 className="font-bold">{action.kind==="respond"?"Provide requested information":action.kind==="accept"?"Accept hospital invitation":"Withdraw request"}</h2><p>{action.request.locationName}</p>
        {action.kind==="respond"?<label className="block text-sm font-semibold">Additional information<textarea className={field} disabled={busy} maxLength={1000} rows={4} value={info} onChange={e=>setInfo(e.target.value)}/></label>:<p className="text-sm">{action.kind==="accept"?"Acceptance is recorded by the server; approval status remains authoritative.":"This withdraws the pending request."}</p>}
        <div className="flex gap-2"><button className={button} disabled={busy} onClick={reset}>Close</button><button className={primary} disabled={busy||!profile.accountActive||(action.kind==="respond"&&!info.trim())} onClick={()=>void mutate(()=>action.kind==="respond"?api.respondAffiliation(action.request.id,info):action.kind==="accept"?api.acceptInvite(action.request.id):api.withdraw(action.request.kind,action.request.id))}>{busy?"Submitting…":"Confirm"}</button></div>
      </section>}
    </>}
  </section>;
}
