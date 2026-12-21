// Module C draft only. Promote DTOs to /src/contract only after team approval.
export type Id = string;
export type Location = { kind: "hospital" | "clinic"; id: Id; name: string };
export type Provider = { doctorId: Id; name: string; specialty: string; location: Location; approved: boolean; active: boolean };
export type Slot = { id: Id; doctorId: Id; locationId: Id; startsAt: string; endsAt: string };
export type AppointmentStatus = "booked" | "cancelled" | "completed" | "no_show";
export type Appointment = {
  id: Id; slotId: Id; patientId: Id; doctorId: Id; locationId: Id;
  visitType: string; purpose: string; status: AppointmentStatus; cancellationReason?: string;
};
export type Actor =
  | { role: "patient"; patientId: Id }
  | { role: "doctor"; doctorId: Id; locationId: Id; approved: boolean }
  | { role: "hospital_admin"; hospitalId: Id };
export type SearchFilters = { query?: string; specialty?: string; locationId?: Id };
export type BookingErrorCode = "FORBIDDEN" | "NOT_VERIFIED" | "SLOT_TAKEN" | "INVALID_TRANSITION" | "VALIDATION_FAILED";
export class BookingError extends Error {
  readonly code: BookingErrorCode;
  constructor(code: BookingErrorCode, message: string) {
    super(message); this.name = "BookingError"; this.code = code;
  }
}
export type BookingEvent = { action: "appointment.booked" | "appointment.cancelled" | "appointment.completed" | "appointment.no_show"; appointment: Appointment; actor: Actor; occurredAt: string; rescheduledFrom?: Id; rescheduledTo?: Id };
export type BookingPort = {
  searchProviders(actor: Actor, filters?: SearchFilters): Provider[];
  listSlots(actor: Actor, doctorId: Id, locationId: Id): Slot[];
  bookAppointment(actor: Actor, slotId: Id, patientId: Id, visitType: string, purpose: string): Appointment;
  rescheduleAppointment(actor: Actor, id: Id, newSlotId: Id): Appointment;
  cancelAppointment(actor: Actor, id: Id, reason: string): Appointment;
  setAppointmentOutcome(actor: Actor, id: Id, outcome: "completed" | "no_show"): Appointment;
  listAppointments(actor: Actor): Appointment[];
  upsertAvailability(actor: Actor, slot: Slot, op?: "upsert" | "delete"): Slot;
  manageHospitalSlots(actor: Actor, op: "create" | "edit" | "delete", slot: Slot): Slot;
};
export const bookingRpcNames = {
  searchProviders: "search_providers",
  bookAppointment: "book_appointment",
  cancelAppointment: "cancel_appointment",
  rescheduleAppointment: "reschedule_appointment",
  setAppointmentOutcome: "set_appointment_outcome",
  upsertAvailability: "upsert_availability",
  manageHospitalSlots: "manage_hospital_slots",
} as const;
