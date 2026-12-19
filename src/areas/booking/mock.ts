import { BookingError } from "./contracts.ts";
import type { Actor, Appointment, BookingEvent, BookingPort, Id, Provider, SearchFilters, Slot } from "./contracts.ts";

type Seed = { providers: Provider[]; slots: Slot[]; appointments?: Appointment[] };
const copy = <T>(v: T): T => structuredClone(v);
function requireThat(ok: unknown, code: BookingError["code"], message: string): asserts ok {
  if (!ok) throw new BookingError(code, message);
}

/**
 * Development-only in-memory adapter, scoped by role for UI tests.
 * The actor is synthetic. Production must obtain identity from Auth and
 * perform checks and writes atomically in server RPCs.
 */
export function createBookingMock(seed: Seed, clock = () => new Date(), makeId: () => Id = () => crypto.randomUUID()) {
  const providers = copy(seed.providers);
  const slots = new Map(seed.slots.map(s => [s.id, copy(s)]));
  const removedSlots = new Map<Id, Slot>();
  const rows = new Map((seed.appointments ?? []).map(a => [a.id, copy(a)]));
  const events: BookingEvent[] = [];
  const pendingSessionClosures = new Set<Id>();
  const occupied = (slotId: Id) => [...rows.values()].some(a => a.slotId === slotId && a.status !== "cancelled");
  const provider = (doctorId: Id, locationId: Id) => providers.find(p => p.doctorId === doctorId && p.location.id === locationId);
  const visibleProvider = (doctorId: Id, locationId: Id) => {
    const p = provider(doctorId, locationId);
    return p?.approved && p.active ? p : undefined;
  };
  const getAppointment = (id: Id) => {
    const row = rows.get(id);
    requireThat(row, "FORBIDDEN", "Appointment unavailable.");
    return row;
  };
  function canAccess(actor: Actor, a: Appointment) {
    if (actor.role === "patient") return actor.patientId === a.patientId;
    if (actor.role === "doctor") return actor.approved && actor.doctorId === a.doctorId && actor.locationId === a.locationId && !!visibleProvider(a.doctorId, a.locationId);
    return actor.role === "hospital_admin" && actor.hospitalId === a.locationId && provider(a.doctorId, a.locationId)?.location.kind === "hospital";
  }
  function project(actor: Actor, row: Appointment): Appointment {
    if (actor.role !== "hospital_admin") return copy(row);
    const { id, slotId, doctorId, locationId, status } = row;
    return { id, slotId, doctorId, locationId, status, patientId: "Masked", purpose: "", visitType: "" };
  }
  function record(action: BookingEvent["action"], actor: Actor, appointment: Appointment, links: Pick<BookingEvent,"rescheduledFrom"|"rescheduledTo"> = {}) {
    events.push({ action, actor: copy(actor), appointment: copy(appointment), occurredAt: clock().toISOString(), ...links });
    if (action !== "appointment.booked") pendingSessionClosures.add(appointment.id);
  }
  function validateSlot(slot: Slot) {
    const start = Date.parse(slot.startsAt), end = Date.parse(slot.endsAt);
    requireThat(Number.isFinite(start) && Number.isFinite(end) && start < end && start > clock().getTime(), "VALIDATION_FAILED", "Choose a valid future time.");
    requireThat(visibleProvider(slot.doctorId, slot.locationId), "NOT_VERIFIED", "Provider is not approved and active at this location.");
    // One doctor cannot be booked in overlapping slots, even at two different locations.
    requireThat(![...slots.values()].some(s => s.id !== slot.id && s.doctorId === slot.doctorId &&
      start < Date.parse(s.endsAt) && end > Date.parse(s.startsAt)), "VALIDATION_FAILED", "Availability overlaps another slot.");
  }
  function writeSlot(slot: Slot) {
    const existing = slots.get(slot.id);
    requireThat(!removedSlots.has(slot.id), "FORBIDDEN", "Slot unavailable.");
    if (existing) {
      requireThat(existing.doctorId === slot.doctorId && existing.locationId === slot.locationId, "FORBIDDEN", "Cannot move a slot to another doctor or location.");
      requireThat(![...rows.values()].some(row => row.slotId === slot.id), "INVALID_TRANSITION", "Preserve booked and cancelled appointment history; create a new slot instead.");
    }
    validateSlot(slot); slots.set(slot.id, copy(slot)); return copy(slot);
  }
  const api: BookingPort = {
    searchProviders(actor, filters: SearchFilters = {}) {
      requireThat(actor.role === "patient", "FORBIDDEN", "Patient access required.");
      const q = filters.query?.trim().toLowerCase() ?? "";
      return copy(providers.filter(p => p.approved && p.active &&
        (!filters.specialty || p.specialty === filters.specialty) &&
        (!filters.locationId || p.location.id === filters.locationId) &&
        (!q || [p.name, p.specialty, p.location.name].join(" ").toLowerCase().includes(q))));
    },
    listSlots(actor, doctorId, locationId) {
      requireThat(actor.role === "patient" || (actor.role === "doctor" && actor.approved && actor.doctorId === doctorId && actor.locationId === locationId) ||
        (actor.role === "hospital_admin" && actor.hospitalId === locationId && provider(doctorId, locationId)?.location.kind === "hospital"),
        "FORBIDDEN", "Slot access denied.");
      requireThat(visibleProvider(doctorId, locationId), "NOT_VERIFIED", "Provider is not approved and active.");
      return copy([...slots.values()].filter(s => s.doctorId === doctorId && s.locationId === locationId &&
        Date.parse(s.startsAt) > clock().getTime() && (actor.role !== "patient" || !occupied(s.id)))
        .sort((a,b) => Date.parse(a.startsAt) - Date.parse(b.startsAt)));
    },
    bookAppointment(actor, slotId, patientId, visitType, purpose) {
      requireThat(actor.role === "patient" && actor.patientId === patientId, "FORBIDDEN", "Book only for the current patient.");
      const s = slots.get(slotId);
      requireThat(s && !occupied(slotId), "SLOT_TAKEN", "That time was just booked. Pick another.");
      requireThat(Date.parse(s.startsAt) > clock().getTime(), "VALIDATION_FAILED", "Choose a future time.");
      requireThat(visibleProvider(s.doctorId, s.locationId), "NOT_VERIFIED", "Provider is not approved and active.");
      requireThat(visitType.trim() && purpose.trim(), "VALIDATION_FAILED", "Enter visit type and purpose.");
      const future = [...rows.values()].filter(a => a.patientId === patientId && a.doctorId === s.doctorId &&
        a.status === "booked" && Date.parse(slots.get(a.slotId)?.startsAt ?? "") > clock().getTime());
      requireThat(future.length < 3, "VALIDATION_FAILED", "Maximum three future appointments with the same doctor.");
      // No await between availability check and insert: one synchronous mock transaction.
      const a: Appointment = { id: makeId(), slotId, patientId, doctorId: s.doctorId, locationId: s.locationId, visitType: visitType.trim(), purpose: purpose.trim(), status: "booked" };
      rows.set(a.id, a); record("appointment.booked", actor, a); return copy(a);
    },
    rescheduleAppointment(actor, id, newSlotId) {
      const old = getAppointment(id);
      requireThat(canAccess(actor, old), "FORBIDDEN", "Appointment unavailable.");
      requireThat(old.status === "booked", "INVALID_TRANSITION", "Appointment is not active.");
      const from = slots.get(old.slotId), to = slots.get(newSlotId), now = clock().getTime();
      requireThat(from && Date.parse(from.startsAt)>now, "VALIDATION_FAILED", "Only future appointments can be rescheduled.");
      if (actor.role === "patient") requireThat(Date.parse(from.startsAt)-now>=7200000, "VALIDATION_FAILED", "Rescheduling closes two hours before the appointment.");
      requireThat(newSlotId!==old.slotId, "VALIDATION_FAILED", "Choose a different time.");
      requireThat(to && !occupied(newSlotId), "SLOT_TAKEN", "That time was just booked. Pick another.");
      requireThat(to.doctorId===old.doctorId && to.locationId===old.locationId && Date.parse(to.startsAt)>now, "VALIDATION_FAILED", "Choose a future time with the same provider and workplace.");
      requireThat(visibleProvider(old.doctorId,old.locationId), "NOT_VERIFIED", "Provider is not approved and active.");
      // Generate the replacement before mutating the original; preserve its history.
      const replacement: Appointment = {...old,id:makeId(),slotId:newSlotId,status:"booked"};
      requireThat(!rows.has(replacement.id), "INVALID_TRANSITION", "Appointment ID already exists.");
      delete replacement.cancellationReason;
      old.status="cancelled"; old.cancellationReason="Rescheduled";
      rows.set(replacement.id,replacement);
      record("appointment.cancelled",actor,old,{rescheduledTo:replacement.id});
      record("appointment.booked",actor,replacement,{rescheduledFrom:old.id});
      return project(actor,replacement);
    },
    cancelAppointment(actor, id, reason) {
      const a = getAppointment(id);
      requireThat(canAccess(actor, a), "FORBIDDEN", "Appointment unavailable.");
      requireThat(a.status === "booked", "INVALID_TRANSITION", "Appointment is not active.");
      requireThat(reason.trim(), "VALIDATION_FAILED", "A reason is required.");
      const starts = Date.parse(slots.get(a.slotId)?.startsAt ?? "");
      if (actor.role === "patient") requireThat(starts - clock().getTime() >= 2 * 60 * 60 * 1000, "VALIDATION_FAILED", "Patient cancellation closes two hours before the appointment.");
      a.status = "cancelled"; a.cancellationReason = reason.trim(); record("appointment.cancelled", actor, a); return project(actor, a);
    },
    setAppointmentOutcome(actor, id, outcome) {
      const a = getAppointment(id);
      requireThat(actor.role === "doctor" && canAccess(actor, a), "FORBIDDEN", "Doctor scope required.");
      requireThat(a.status === "booked", "INVALID_TRANSITION", "Appointment is not active.");
      requireThat(outcome === "completed" || outcome === "no_show", "VALIDATION_FAILED", "Invalid outcome.");
      a.status = outcome; record(outcome === "completed" ? "appointment.completed" : "appointment.no_show", actor, a);
      return copy(a);
    },
    listAppointments(actor) { return [...rows.values()].filter(a => canAccess(actor, a)).map(a => project(actor, a)); },
    upsertAvailability(actor, slot, op = "upsert") {
      requireThat(actor.role === "doctor" && actor.approved && actor.doctorId === slot.doctorId && actor.locationId === slot.locationId && visibleProvider(slot.doctorId, slot.locationId)?.location.kind === "clinic",
        "FORBIDDEN", "Doctors may manage their approved clinic availability only.");
      requireThat(op === "upsert" || op === "delete", "VALIDATION_FAILED", "Invalid operation.");
      if (op === "delete") {
        const existing = slots.get(slot.id);
        requireThat(existing && existing.doctorId === slot.doctorId && existing.locationId === slot.locationId, "FORBIDDEN", "Slot unavailable.");
        requireThat(!occupied(slot.id), "INVALID_TRANSITION", "Cancel the booking before removing its appointment time.");
        const removed = copy(existing!); removedSlots.set(slot.id, removed); slots.delete(slot.id); return removed;
      }
      return writeSlot(slot);
    },
    manageHospitalSlots(actor, op, slot) {
      requireThat(actor.role === "hospital_admin" && actor.hospitalId === slot.locationId && provider(slot.doctorId, slot.locationId)?.location.kind === "hospital", "FORBIDDEN", "Hospital scope required.");
      const existing = slots.get(slot.id);
      if (op === "create") requireThat(!existing, "VALIDATION_FAILED", "Slot already exists.");
      else requireThat(existing && existing.locationId === actor.hospitalId && existing.doctorId === slot.doctorId, "FORBIDDEN", "Slot unavailable.");
      if (op === "delete") {
        requireThat(!occupied(slot.id), "INVALID_TRANSITION", "Cancel the booking with a reason before deleting.");
        const removed = copy(existing!); removedSlots.set(slot.id, removed); slots.delete(slot.id); return removed;
      }
      return writeSlot(slot);
    }
  };
  return {
    api,
    // Mock-only outputs: A's real session/audit/notification service will consume transactional server events.
    snapshot: () => copy({ appointments: [...rows.values()], slots: [...slots.values()], removedSlots: [...removedSlots.values()], events, pendingSessionClosures: [...pendingSessionClosures] })
  };
}
