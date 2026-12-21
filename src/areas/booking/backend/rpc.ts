import { BookingError } from "../contracts.ts";
import type { Appointment, BookingErrorCode, Id, Location, Provider, SearchFilters, Slot } from "../contracts.ts";

// Inject the shared signed-in Supabase client. Never pass a service-role key or
// a synthetic user/role in RPC arguments.
export type RpcTransport = (name: string, args?: Record<string, unknown>) =>
  PromiseLike<{ data: unknown; error: { message?: string; code?: string } | null }>;
export type AppointmentWithTime = Appointment & { startsAt: string; endsAt: string };
export interface BookingBackend {
  searchProviders(filters?: SearchFilters): Promise<Provider[]>;
  listSlots(doctorId: Id, locationId: Id): Promise<Slot[]>;
  listAppointments(): Promise<AppointmentWithTime[]>;
  bookAppointment(slotId: Id, patientId: Id, visitType: string, purpose: string): Promise<Appointment>;
  rescheduleAppointment(id: Id, newSlotId: Id): Promise<Appointment>;
  cancelAppointment(id: Id, reason: string): Promise<Appointment>;
  setAppointmentOutcome(id: Id, outcome: "completed" | "no_show"): Promise<Appointment>;
  upsertAvailability(slot: Slot, op?: "upsert" | "delete"): Promise<Slot>;
  manageHospitalSlots(op: "create" | "edit" | "delete", slot: Slot): Promise<Slot>;
}
const messages: Record<BookingErrorCode, string> = {
  SLOT_TAKEN: "That time was just booked. Pick another.",
  FORBIDDEN: "You do not have access to this booking.",
  NOT_VERIFIED: "This provider is not approved and active.",
  INVALID_TRANSITION: "This appointment or slot cannot be changed in its current state.",
  VALIDATION_FAILED: "Check the booking details and availability, then try again."
};
function fail() { throw new Error("Unexpected booking response. Refresh and try again."); }
function row(v: unknown): Record<string, unknown> {
  if (!v || typeof v !== "object" || Array.isArray(v)) return fail() as never;
  return v as Record<string, unknown>;
}
function str(v: unknown): string { if (typeof v !== "string") return fail() as never; return v; }
function flag(v: unknown): boolean { if (typeof v !== "boolean") return fail() as never; return v; }
function timestamp(v: unknown): string {
  const s = str(v);
  if (!Number.isFinite(Date.parse(s))) return fail() as never;
  return new Date(s).toISOString();
}
function list<T>(v: unknown, parse: (v: unknown) => T): T[] { if (!Array.isArray(v)) return fail() as never; return v.map(parse); }
function provider(v: unknown): Provider {
  const p = row(v), l = row(p.location), kind = str(l.kind);
  if (kind !== "hospital" && kind !== "clinic") return fail() as never;
  const location: Location = { kind, id: str(l.id), name: str(l.name) };
  return { doctorId: str(p.doctorId), name: str(p.name), specialty: str(p.specialty), location, approved: flag(p.approved), active: flag(p.active) };
}
function slot(v: unknown): Slot {
  const s = row(v);
  return { id: str(s.id), doctorId: str(s.doctorId), locationId: str(s.locationId), startsAt: timestamp(s.startsAt), endsAt: timestamp(s.endsAt) };
}
function appointment(v: unknown): Appointment {
  const a = row(v), status = str(a.status);
  if (status !== "booked" && status !== "cancelled" && status !== "completed" && status !== "no_show") return fail() as never;
  return { id: str(a.id), slotId: str(a.slotId), patientId: str(a.patientId), doctorId: str(a.doctorId), locationId: str(a.locationId), visitType: str(a.visitType), purpose: str(a.purpose), status,
    ...(a.cancellationReason == null ? {} : { cancellationReason: str(a.cancellationReason) }) };
}
function datedAppointment(v: unknown): AppointmentWithTime {
  const a = row(v);
  return { ...appointment(a), startsAt: timestamp(a.startsAt), endsAt: timestamp(a.endsAt) };
}
export function createBookingBackend(rpc: RpcTransport): BookingBackend {
  async function call<T>(name: string, args: Record<string, unknown>, parse: (data: unknown) => T): Promise<T> {
    // Do not auto-retry a mutation: the server may have committed before a connection was lost.
    const { data, error } = await rpc(name, args);
    if (error) {
      const code = (Object.keys(messages) as BookingErrorCode[]).find(key => error.message === key);
      if (code) throw new BookingError(code, messages[code]);
      throw new Error("Booking service unavailable. Refresh before trying again.");
    }
    return parse(data);
  }
  return {
    searchProviders: (filters = {}) => call("search_providers", { filters }, v => list(v, provider)),
    listSlots: (doctorId, locationId) => call("list_appointment_slots", { doctor_id: doctorId, location_id: locationId }, v => list(v, slot)),
    listAppointments: () => call("list_appointments", {}, v => list(v, datedAppointment)),
    bookAppointment: (slotId, patientId, visitType, purpose) => call("book_appointment", { slot_id: slotId, patient_id: patientId, visit_type: visitType, purpose }, appointment),
    rescheduleAppointment: (id, newSlotId) => call("reschedule_appointment", { id, new_slot_id: newSlotId }, v => {
      const a=appointment(v);
      if(a.id===id || a.slotId!==newSlotId || a.status!=="booked") return fail() as never;
      return a;
    }),
    cancelAppointment: (id, reason) => call("cancel_appointment", { id, reason }, appointment),
    setAppointmentOutcome: (id, outcome) => call("set_appointment_outcome", { id, outcome }, appointment),
    upsertAvailability: (payload, op = "upsert") => call("upsert_availability", { payload: op === "delete" ? { ...payload, op } : payload }, slot),
    manageHospitalSlots: (op, payload) => call("manage_hospital_slots", { op, payload }, slot)
  };
}
