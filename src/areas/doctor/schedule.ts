import { scheduleForDay } from "./workflows.ts";
import type { AppointmentStatus } from "../booking/contracts.ts";
import type { BookingBackend } from "../booking/backend/rpc.ts";

// Local view model only. Supply already-authorized summaries through the team adapter.
export type VisitSummary = {
  id: string; patientLabel: string; visitType: string; startsAt: string;
  status: AppointmentStatus; checkedIn?: boolean; canRecordOutcome: boolean;
};
export type DoctorDay = {
  contextId: string; greeting: string; workplace: string; now: string;
  visits: readonly VisitSummary[]; availableSlotsToday: number;
  pendingLookups?: number;
};

export function splitSchedule(data: DoctorDay) {
  const now = new Date(data.now);
  const today = scheduleForDay(data.visits, now).map(row => row.visit);
  const ids = new Set(today.map(v => v.id));
  const upcoming = data.visits.filter(v => v.status === "booked" &&
    !ids.has(v.id) && Date.parse(v.startsAt) > now.getTime())
    .sort((a,b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  // An unresolved past visit must not disappear at the local midnight boundary.
  const overdue = data.visits.filter(v => v.status === "booked" &&
    !ids.has(v.id) && Number.isFinite(Date.parse(v.startsAt)) && Date.parse(v.startsAt) <= now.getTime())
    .sort((a,b) => Date.parse(b.startsAt) - Date.parse(a.startsAt));
  const booked = today.filter(v => v.status === "booked");
  const history = data.visits.filter(v => v.status !== "booked" && Number.isFinite(Date.parse(v.startsAt)))
    .sort((a,b) => Date.parse(b.startsAt) - Date.parse(a.startsAt));
  return { today, upcoming, overdue, history, booked: booked.length,
    checkedIn: booked.filter(v => v.checkedIn).length };
}
export const visitTime = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Karachi", day: "numeric", month: "short",
  hour: "numeric", minute: "2-digit", hour12: true
});


// Doctor-only UI helper; the authenticated booking RPC is the authority for
// actor/workplace scope, status transitions, session closure and notification.
export const validDoctorCancelReason = (reason: string) =>
  reason.trim().length > 0 && reason.trim().length <= 1000;
export async function cancelDoctorVisit(api: Pick<BookingBackend,"cancelAppointment">, id: string, reason: string) {
  if (!id || !validDoctorCancelReason(reason)) throw new Error("Enter a cancellation reason.");
  const result = await api.cancelAppointment(id, reason.trim());
  if (result.id !== id || result.status !== "cancelled") throw new Error("Cancellation not confirmed.");
}
