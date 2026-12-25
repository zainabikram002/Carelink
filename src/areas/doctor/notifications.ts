import type { Actor, BookingEvent } from "../booking/contracts.ts";

// Shape matches the existing A-owned Notification projection. No clinical payloads.
export type DoctorNotification = {
  id: string; title: string; body: string; entityType: string;
  entityId: string; createdAt: string; readAt: string | null;
};
export interface DoctorNotificationPort {
  list(): Promise<DoctorNotification[]>;
  markNotificationRead(id: string): Promise<void>;
  markAllNotificationsRead(): Promise<void>;
}
type Doctor = Extract<Actor,{role:"doctor"}>;
const isDate=(s:unknown):s is string=>typeof s==="string"&&Number.isFinite(Date.parse(s));
export const unreadCount=(rows:readonly DoctorNotification[])=>rows.filter(r=>r.readAt===null).length;

// A's authenticated projection is authoritative. This parser prevents malformed
// data from silently appearing as an empty inbox; it cannot grant access.
export function validateDoctorNotifications(raw:unknown):DoctorNotification[]{
  if(!Array.isArray(raw))throw Error("Notifications unavailable.");
  const ids=new Set<string>();
  const str=(x:unknown):x is string=>typeof x==="string"&&!!x.trim();
  return raw.map(x=>{
    if(!x||typeof x!=="object"||!str(x.id)||ids.has(x.id)||!str(x.title)||typeof x.body!=="string"||
      !str(x.entityType)||!str(x.entityId)||!isDate(x.createdAt)||(x.readAt!==null&&!isDate(x.readAt)))throw Error("Notifications unavailable.");
    ids.add(x.id);
    return {id:x.id,title:x.title,body:x.body,entityType:x.entityType,entityId:x.entityId,createdAt:x.createdAt,readAt:x.readAt};
  }).sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt));
}
export function createDoctorNotificationPort(api:DoctorNotificationPort):DoctorNotificationPort{
  return {
    async list(){return validateDoctorNotifications(await api.list());},
    async markNotificationRead(id){if(!id.trim())throw Error("Notification unavailable.");await api.markNotificationRead(id);},
    async markAllNotificationsRead(){await api.markAllNotificationsRead();}
  };
}

// Development-only projection from successful booking events, not a production
// notification service. No raw appointment, patient, reason or purpose in output.
export function doctorBookingNotifications(events:readonly BookingEvent[],actor:Doctor,read:ReadonlyMap<string,string>=new Map()):DoctorNotification[]{
  if(!actor.approved||!actor.doctorId||!actor.locationId)return [];
  const byId=new Map<string,DoctorNotification>();
  for(const e of events){
    const a=e.appointment;
    if(a.doctorId!==actor.doctorId||a.locationId!==actor.locationId||!isDate(e.occurredAt))continue;
    if(e.actor.role==="doctor")continue; // no self-notification
    let title:string,body:string;
    if(e.action==="appointment.cancelled"&&!e.rescheduledTo){
      title="Appointment cancelled";
      body=e.actor.role==="patient"?"A patient cancelled an appointment at this workplace.":"Your hospital cancelled an appointment at this workplace.";
    }else if(e.action==="appointment.booked"){
      if(e.rescheduledFrom){
        title="Appointment rescheduled";
        body=e.actor.role==="patient"?"A patient changed their appointment time.":"Your hospital changed an appointment time.";
      }else{
        title="New appointment";
        body="A new appointment was booked at this workplace.";
      }
    }else continue; // suppress old cancellation from reschedule; no outcome/slot noise
    const id=e.action+":"+a.id;
    if(!byId.has(id))byId.set(id,{id,title,body,entityType:"appointment",entityId:a.id,createdAt:e.occurredAt,readAt:read.get(id)??null});
  }
  return [...byId.values()].reverse().sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt));
}

// The adapter resolves the signed-in, approved actor on EVERY operation.
// Read state is isolated to the authorized doctor + workplace, survives role
// switching in the local preview, and is deliberately not durable server state.
export function createBookingNotificationDemo(events:()=>readonly BookingEvent[],getActor:()=>Promise<Actor>,clock=()=>new Date()):DoctorNotificationPort{
  const reads=new Map<string,Map<string,string>>();
  async function scoped(){
    const a=await getActor();
    if(a.role!=="doctor"||!a.approved)throw Error("FORBIDDEN");
    const key=JSON.stringify([a.doctorId,a.locationId]);
    if(!reads.has(key))reads.set(key,new Map());
    const state=reads.get(key)!;
    return {state,rows:doctorBookingNotifications(events(),a,state)};
  }
  return {
    async list(){return (await scoped()).rows;},
    async markNotificationRead(id){
      const {rows,state}=await scoped();
      if(!rows.some(r=>r.id===id))throw Error("FORBIDDEN");
      if(!state.has(id))state.set(id,clock().toISOString());
    },
    async markAllNotificationsRead(){
      const {rows,state}=await scoped();
      const now=clock().toISOString();
      for(const r of rows)if(!state.has(r.id))state.set(r.id,now);
    }
  };
}
