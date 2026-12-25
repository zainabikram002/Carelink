import * as React from "react";
import doctorVerificationConsent from "../../../../docs/review/doctor-consent/demo-doctor-verification-v1.txt?raw";
import type { HospitalChoice, RegistrationDocuments, RegistrationFields, RegistrationReceipt } from "../onboarding";
import { professionalRegistrationErrors, receiptIsPending, registrationErrors } from "../onboarding";
import { validConfirmedDoctorIdentity, type ConfirmedDoctorIdentity, type RegisterConfirmedDoctor, type RegisterDoctor } from "../backend/onboarding-port";

const panel="rounded-xl border border-[#D5E1EB] bg-white p-5";
const field="w-full rounded-[7px] border border-[#D5E1EB] bg-white p-2.5 text-sm focus-visible:outline-2 focus-visible:outline-[#719AC3]";
const button="rounded-[7px] border border-[#D5E1EB] px-3 py-2 text-sm font-semibold text-[#0F2744] hover:bg-[#DBEAFE] focus-visible:outline-2 focus-visible:outline-[#719AC3] disabled:opacity-50";
const primary=button+" bg-[#0F2744] !text-white hover:!bg-[#142C40]";
type Props={
  hospitals:HospitalChoice[];
  directoryState:"loading"|"ready"|"error";
  reloadDirectory:()=>void;
  onSignIn:()=>void;
} & ({mode:"mock";register:RegisterDoctor}|{mode:"supabase";identity:ConfirmedDoctorIdentity;register:RegisterConfirmedDoctor});
const initial:RegistrationFields={registrationNumber:"",fullName:"",email:"",phone:"",qualification:"",specialty:"",yearsExperience:"",workplace:"independent",hospitalId:"",department:""};
export function DoctorOnboarding(props:Props){
  // Never preserve evidence or passwords across identity/mode switches.
  if(props.mode==="supabase"&&!validConfirmedDoctorIdentity(props.identity))
    return <section role="alert" className={panel}>Confirm your email before registration. <button className={button} onClick={props.onSignIn}>Return to sign in</button></section>;
  const key=props.mode==="mock"?"mock":JSON.stringify([props.identity.userId,props.identity.loginId,props.identity.email]);
  return <DoctorRegistrationForm key={key} {...props}/>;
}
function DoctorRegistrationForm(props:Props){
  const {hospitals,directoryState,reloadDirectory,onSignIn,mode}=props;
  const [fields,setFields]=React.useState(()=>props.mode==="supabase"?{...initial,email:props.identity.email}:initial);
  const [docs,setDocs]=React.useState<Partial<RegistrationDocuments>>({});
  const [password,setPassword]=React.useState("");
  const [confirmation,setConfirmation]=React.useState("");
  const [consent,setConsent]=React.useState(false);
  const [errors,setErrors]=React.useState<string[]>([]);
  const [busy,setBusy]=React.useState(false);
  const [uncertain,setUncertain]=React.useState(false);
  const [receipt,setReceipt]=React.useState<RegistrationReceipt>();
  const lock=React.useRef(false);
  const live=React.useRef(true);
  React.useEffect(()=>{live.current=true;return()=>{live.current=false;};},[]);
  function change<K extends keyof RegistrationFields>(k:K,v:RegistrationFields[K]){setFields(old=>({...old,[k]:v}));}
  async function submit(e:React.FormEvent){
    e.preventDefault();
    if(lock.current||uncertain)return;
    const validation=mode==="mock"?registrationErrors(fields,docs,password,confirmation,consent,hospitals):professionalRegistrationErrors(fields,docs,consent,hospitals,false);
    if(fields.workplace==="hospital"&&directoryState!=="ready")validation.push("Wait for the hospital directory.");
    setErrors(validation);
    if(validation.length||!docs.photo||!docs.licence||!docs.degree)return;
    lock.current=true;setBusy(true);
    try{
      const professional={registrationNumber:fields.registrationNumber.trim().toUpperCase(),fullName:fields.fullName.trim(),
        qualification:fields.qualification.trim(),specialty:fields.specialty.trim(),yearsExperience:fields.yearsExperience,workplace:fields.workplace,
        hospitalId:fields.workplace==="hospital"?fields.hospitalId:"",
        department:fields.workplace==="hospital"?fields.department.trim():"",verificationConsent:true as const,
        documents:{photo:docs.photo,licence:docs.licence,degree:docs.degree}};
      const r=props.mode==="mock"?await props.register({...professional,email:fields.email.trim(),phone:fields.phone.trim(),password}):
        await props.register(professional);
      if(!live.current)return;
      if(!receiptIsPending(r,fields.workplace))throw new Error("Unexpected receipt");
      setReceipt(r);setPassword("");setConfirmation("");setDocs({});setFields(initial);setErrors([]);
    }catch{
      if(live.current){
        setErrors(["Could not confirm registration. Check sign-in, your email and verification status before submitting again."]);
        setUncertain(true);setPassword("");setConfirmation("");setDocs({});
      }
    }finally{lock.current=false;if(live.current)setBusy(false);}
  }
  if(receipt)return <section className={panel+" space-y-4 text-[#142C40]"}>
    <h1 className="text-2xl font-bold text-[#0F2744]">Registration submitted</h1>
    <p role="status">Your professional account requires verification. No clinical privileges have been granted.</p>
    {mode==="mock"&&<p className="text-sm text-[#64748B]">Demo receipt only · no real account created</p>}
    <dl className="grid gap-3 sm:grid-cols-2"><div className="rounded-lg bg-[#F8FAFC] p-4"><dt className="font-semibold">Professional verification</dt><dd>Pending review</dd></div>
    <div className="rounded-lg bg-[#F8FAFC] p-4"><dt className="font-semibold">Hospital affiliation</dt><dd>{receipt.affiliationStatus==="pending"?"Pending hospital review":"Not requested · no workplace selected"}</dd></div></dl>
    <p className="text-sm">Licence approval and workplace approval are independent. You can request a hospital affiliation later. A private clinic is optional.</p>
    <button className={primary} onClick={onSignIn}>Continue to sign in</button>
  </section>;
  const inputs:Array<[keyof RegistrationFields,string,string]>=[["fullName","Full legal name","text"],["registrationNumber","Professional registration number (PMDC)","text"],["qualification","Qualification","text"],["specialty","Specialisation","text"],["yearsExperience","Years of experience","number"],["email","Professional email","email"],...(mode==="mock"?[["phone","Phone","tel"] as [keyof RegistrationFields,string,string]]:[])];
  return <section className={panel+" text-[#142C40]"}>
    <h1 className="text-2xl font-bold text-[#0F2744]">Doctor registration</h1>
    <p className="my-2 text-sm text-[#64748B]">Your profile is manually reviewed before clinical access is enabled.</p>
    {mode==="mock"&&<p className="rounded-lg bg-[#F8FAFC] p-3 text-sm">Fictional demo only. Use fictional details and sample documents and a sample picture, not real credentials.</p>}
    <form onSubmit={e=>void submit(e)} noValidate className="mt-4 space-y-5">
      <fieldset disabled={busy||uncertain} className="space-y-5">
        <h2 className="font-bold">Professional details</h2>
        <div className="grid gap-3 sm:grid-cols-2">{inputs.map(([k,label,type])=><label key={k} className="block text-sm font-semibold">{label}<input type={type} min={type==="number"?0:undefined} max={type==="number"?80:undefined} className={field} required readOnly={mode==="supabase"&&(k==="email"||k==="phone")} value={fields[k]} onChange={e=>change(k,e.target.value as RegistrationFields[typeof k])}/></label>)}</div>
        <h2 className="font-bold">Profile picture</h2>
        <label className="block text-sm font-semibold">Upload picture<input className={field} type="file" required accept="image/jpeg,image/png" onChange={e=>setDocs({...docs,photo:e.target.files?.[0]})}/></label>
        <p className="text-xs text-[#64748B]">JPG or PNG, up to 3.5 MB.</p>
        <h2 className="font-bold">Verification documents</h2>
        {(["licence","degree"] as const).map(key=><label key={key} className="block text-sm font-semibold">{key==="licence"?"Licence evidence":"Degree evidence"} (PDF, JPG or PNG up to 3.5 MB)<input className={field} type="file" required accept="application/pdf,image/jpeg,image/png" onChange={e=>setDocs({...docs,[key]:e.target.files?.[0]})}/></label>)}
        <h2 className="font-bold">First workplace</h2>
        <p className="text-sm text-[#64748B]">Choose a hospital if you have one. You can add a workplace later; registering a private clinic is never required.</p>
        <label className="block text-sm font-semibold">Workplace type<select className={field} value={fields.workplace} onChange={e=>{change("workplace",e.target.value==="hospital"?"hospital":"independent");change("hospitalId","");change("department","");}}><option value="independent">No workplace yet / independent</option><option value="hospital">Hospital affiliation</option></select></label>
        {fields.workplace==="hospital"&&<div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm font-semibold">Hospital<select className={field} disabled={directoryState!=="ready"} value={fields.hospitalId} onChange={e=>change("hospitalId",e.target.value)}><option value="">Choose hospital</option>{hospitals.map(h=><option key={h.id} value={h.id}>{h.name}</option>)}</select></label>
          <label className="block text-sm font-semibold">Department<input className={field} value={fields.department} onChange={e=>change("department",e.target.value)}/></label>
          {directoryState==="loading"&&<p role="status">Loading hospitals…</p>}{directoryState==="error"&&<p role="alert">Hospital directory unavailable. <button type="button" className={button} onClick={reloadDirectory}>Retry</button></p>}
          {directoryState==="ready"&&!hospitals.length&&<p>No participating hospitals available.</p>}
        </div>}
        {mode==="supabase"?<p className="text-sm text-[#64748B]">Your confirmed email is used for this application. Phone verification is not required; your application still needs manual professional review.</p>:<>
        <h2 className="font-bold">Account security</h2>
        <div className="grid gap-3 sm:grid-cols-2"><label className="block text-sm font-semibold">Create password<input className={field} type="password" autoComplete="new-password" value={password} onChange={e=>setPassword(e.target.value)}/></label><label className="block text-sm font-semibold">Confirm password<input className={field} type="password" autoComplete="new-password" value={confirmation} onChange={e=>setConfirmation(e.target.value)}/></label></div></>}
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/><span className="whitespace-pre-line">{doctorVerificationConsent.trim()}</span></label>
      </fieldset>
      {!!errors.length&&<ul role="alert" className="list-disc space-y-1 rounded-lg border border-red-200 p-4 pl-8 text-sm text-red-800">{errors.map(error=><li key={error}>{error}</li>)}</ul>}
      {!uncertain&&<button type="submit" className={primary} disabled={busy}>{busy?"Submitting…":"Submit registration"}</button>}
      {uncertain&&<button type="button" className={button} onClick={onSignIn}>Check sign-in</button>}
    </form>
  </section>;
}
