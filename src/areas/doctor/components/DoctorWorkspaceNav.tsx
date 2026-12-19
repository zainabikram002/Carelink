import * as React from "react";
import { CalendarDays, ClipboardList, House, LayoutDashboard, Settings, ShieldAlert, UsersRound, Clock3, ScanLine } from "lucide-react";
import type { LucideIcon } from "lucide-react";

// C-owned navigation content only. The shared portal shell and router remain D-owned.
export type DoctorNavKey="overview"|"schedule"|"patients"|"clinical"|"availability"|"clinic"|"emergency"|"profile"|"lookup"|"notifications"|"body-map";
const doctorItems:ReadonlyArray<{key:DoctorNavKey;label:string;icon:LucideIcon}>=[
  {key:"overview",label:"Overview",icon:LayoutDashboard},
  {key:"schedule",label:"Today's schedule",icon:CalendarDays},
  {key:"patients",label:"My patients",icon:UsersRound},
  {key:"clinical",label:"Clinical records",icon:ClipboardList},
  {key:"body-map",label:"Patient body map",icon:ScanLine},
  {key:"lookup",label:"Lookup requests",icon:Clock3},
  {key:"clinic",label:"Private clinic",icon:House},
  {key:"emergency",label:"Emergency access",icon:ShieldAlert},
  {key:"profile",label:"Professional profile",icon:Settings}
];
export function DoctorWorkspaceNav({active,onNavigate,lookupEnabled=false,clinicRegistered=false,bodyMapEnabled=false}:{
  active:DoctorNavKey;onNavigate:(key:DoctorNavKey)=>void;lookupEnabled?:boolean;bodyMapEnabled?:boolean;
  // Must come from the current doctor's server-authorized profile, not another doctor or location type.
  clinicRegistered?:boolean;
}){
  const items=doctorItems.filter(item=>(item.key!=="lookup"||lookupEnabled)&&(item.key!=="clinic"||clinicRegistered)&&(item.key!=="body-map"||bodyMapEnabled));
  function item({key,label,icon:Icon}:{key:DoctorNavKey;label:string;icon:LucideIcon}){
    return <button type="button" key={key} aria-current={(active==="availability"?"clinic":active)===key?"page":undefined}
      className={"group flex w-full items-center gap-3 rounded-[7px] px-3 py-2.5 text-left text-sm transition-colors focus-visible:outline-2 focus-visible:outline-[#719AC3] "+((active==="availability"?"clinic":active)===key?"bg-[#E5EFFB] font-bold text-[#0F2744]":"font-medium text-[#344B60] hover:bg-[#F1F5F9]")}
      onClick={()=>onNavigate(key)}>
      <Icon aria-hidden="true" size={17} strokeWidth={1.7} className="shrink-0 text-[#60778A] group-aria-[current=page]:text-[#0F2744]"/>
      <span>{label}</span>
    </button>;
  }
  return <nav aria-label="Doctor workspace" className="space-y-1">
    {items.map(item)}
  </nav>;
}
export function CareLinkBrand(){
  return <span className="inline-flex items-center gap-2.5 text-[25px] font-extrabold tracking-[-1.2px] text-[#0F2744]" style={{fontFamily:"Manrope, system-ui, sans-serif"}}>
    <svg viewBox="0 0 36 36" aria-hidden="true" className="h-9 w-9 shrink-0 fill-current">
      <path d="M15.2 4.8a4.2 4.2 0 0 1 5.6 0l2.1 1.9a4.2 4.2 0 0 1 .3 5.9l-2.3 2.6a4.2 4.2 0 0 1-5.9.3l-2.1-1.9a4.2 4.2 0 0 1-.3-5.9l2.6-2.9Z"/>
      <path d="M20.8 31.2a4.2 4.2 0 0 1-5.6 0l-2.1-1.9a4.2 4.2 0 0 1-.3-5.9l2.3-2.6a4.2 4.2 0 0 1 5.9-.3l2.1 1.9a4.2 4.2 0 0 1 .3 5.9l-2.6 2.9Z"/>
      <path d="m9.4 15.2 2.8 2.6-2.8 2.9a4.2 4.2 0 0 1-5.9.2 4.2 4.2 0 0 1-.2-5.9 4.2 4.2 0 0 1 6.1.2Zm17.2 5.6-2.8-2.6 2.8-2.9a4.2 4.2 0 0 1 5.9-.2 4.2 4.2 0 0 1 .2 5.9 4.2 4.2 0 0 1-6.1-.2Z"/>
    </svg>
    carelink
  </span>;
}
