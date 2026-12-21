import type { Slot } from "../booking/contracts.ts";
import type { AppointmentWithTime } from "../booking/backend/rpc.ts";
export type CalendarDraft={date:string;start:string;end:string};
export function slotTimes(d:CalendarDraft,now:Date):{startsAt:string;endsAt:string}|null{
  if(!/^\d{4}-\d{2}-\d{2}$/.test(d.date)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(d.start)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(d.end))return null;
  const calendar=new Date(d.date+"T00:00:00Z");
  if(!Number.isFinite(calendar.getTime())||calendar.toISOString().slice(0,10)!==d.date)return null;
  const start=new Date(d.date+"T"+d.start+":00+05:00"),end=new Date(d.date+"T"+d.end+":00+05:00");
  if(!Number.isFinite(now.getTime())||start<=now||end<=start)return null;
  return {startsAt:start.toISOString(),endsAt:end.toISOString()};
}
export function scopedSlots(slots:Slot[],doctorId:string,locationId:string,now:Date){
  return slots.filter(s=>s.doctorId===doctorId&&s.locationId===locationId&&Date.parse(s.startsAt)>now.getTime()&&Date.parse(s.endsAt)>Date.parse(s.startsAt))
    .sort((a,b)=>Date.parse(a.startsAt)-Date.parse(b.startsAt));
}
export function slotStatus(slotId:string,appointments:AppointmentWithTime[]){
  const rows=appointments.filter(a=>a.slotId===slotId);
  return rows.some(a=>a.status!=="cancelled")?"booked":rows.length?"history":"available";
}
export function overlapsSlot(slot:Pick<Slot,"id"|"startsAt"|"endsAt">,slots:Slot[]){
  return slots.some(s=>s.id!==slot.id&&Date.parse(slot.startsAt)<Date.parse(s.endsAt)&&Date.parse(slot.endsAt)>Date.parse(s.startsAt));
}
