import type { Actor } from "../contracts.ts";
import type { createBookingMock } from "../mock.ts";
import type { BookingBackend } from "./rpc.ts";

// Development-only. The UI gets the same async interface in both modes.
// Use ONE shared mock instance across patient/doctor/admin views.
export function createMockBookingBackend(mock: ReturnType<typeof createBookingMock>, actor: Actor): BookingBackend {
  const api = mock.api;
  return {
    async searchProviders(filters) { return api.searchProviders(actor, filters); },
    async listSlots(doctorId, locationId) { return api.listSlots(actor, doctorId, locationId); },
    async listAppointments() {
      const { slots, removedSlots } = mock.snapshot();
      const index = new Map([...slots, ...removedSlots].map(s => [s.id,s]));
      return api.listAppointments(actor).map(a => {
        const s = index.get(a.slotId);
        if (!s) throw new Error("Appointment time unavailable.");
        return { ...a, startsAt: s.startsAt, endsAt: s.endsAt };
      });
    },
    async bookAppointment(slotId,patientId,visitType,purpose) { return api.bookAppointment(actor,slotId,patientId,visitType,purpose); },
    async rescheduleAppointment(id,newSlotId) { return api.rescheduleAppointment(actor,id,newSlotId); },
    async cancelAppointment(id,reason) { return api.cancelAppointment(actor,id,reason); },
    async setAppointmentOutcome(id,outcome) { return api.setAppointmentOutcome(actor,id,outcome); },
    async upsertAvailability(slot,op) { return api.upsertAvailability(actor,slot,op); },
    async manageHospitalSlots(op,slot) { return api.manageHospitalSlots(actor,op,slot); }
  };
}
