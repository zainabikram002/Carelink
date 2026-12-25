import type { Provider, Slot } from "./contracts.ts";
import type { AppointmentWithTime } from "./backend/rpc.ts";

export const bookingTime = new Intl.DateTimeFormat("en-PK",{
  timeZone:"Asia/Karachi", dateStyle:"medium", timeStyle:"short"
});
export const providerKey = (p: Provider) => JSON.stringify([p.doctorId,p.location.id]);
export function availableFor(p: Provider, rows: Slot[], now: Date): Slot[] {
  if (!p.active || !p.approved) return [];
  return rows.filter(s => {
    const start=Date.parse(s.startsAt), end=Date.parse(s.endsAt);
    return s.doctorId===p.doctorId && s.locationId===p.location.id && start>now.getTime() && end>start;
  }).sort((a,b)=>Date.parse(a.startsAt)-Date.parse(b.startsAt));
}
export function appointmentGroups(patientId: string, rows: AppointmentWithTime[], now: Date) {
  const own = rows.filter(a=>a.patientId===patientId && Number.isFinite(Date.parse(a.startsAt)));
  const upcoming = own.filter(a=>a.status==="booked" && Date.parse(a.startsAt)>=now.getTime())
    .sort((a,b)=>Date.parse(a.startsAt)-Date.parse(b.startsAt));
  const history = own.filter(a=>!upcoming.includes(a)).sort((a,b)=>Date.parse(b.startsAt)-Date.parse(a.startsAt));
  return { upcoming, history };
}
export function canCancel(a: AppointmentWithTime, now: Date) {
  return a.status==="booked" && Date.parse(a.startsAt)-now.getTime()>=2*60*60*1000;
}
export function validBooking(visitType: string, purpose: string) {
  return visitType.trim().length>0 && visitType.trim().length<=100 && purpose.trim().length>0 && purpose.trim().length<=1000;
}
