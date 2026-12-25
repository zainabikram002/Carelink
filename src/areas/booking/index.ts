import type { ComponentProps } from 'react'
import { PatientAppointments } from './pages/PatientBooking'

export { PatientAppointments }
export type PatientAppointmentsProps = ComponentProps<typeof PatientAppointments>
export type { BookingBackend } from './backend/rpc'
export { createBookingBackend } from './backend/rpc'
export { createHospitalSchedule } from './backend/hospital'
