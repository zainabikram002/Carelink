// Type-only check against Fatima's actual draft, inside the isolated snapshot.
import type { EmergencyPort } from '../src/areas/doctor/backend/emergency-port'
import type { createDoctorEmergencyActions } from '../src/data'

type Owned = Omit<EmergencyPort, 'matchCareLinkId' | 'load'>
type Compatible<T extends Owned> = T
export type IntegratedActions = Compatible<ReturnType<typeof createDoctorEmergencyActions>>

import type { BookingBackend, RpcTransport } from '../src/areas/booking/backend/rpc'
import type { EnrollmentService } from '../src/areas/doctor/backend/onboarding-port'
import type { mockBooking, bookingRpc, completeDoctorEnrollment } from '../src/data'

type Fits<T, U extends T> = U
export type IntegratedBooking = Fits<BookingBackend, NonNullable<typeof mockBooking>>
export type IntegratedTransport = Fits<RpcTransport, NonNullable<typeof bookingRpc>>
export type IntegratedEnrollment = Fits<EnrollmentService['complete'], NonNullable<typeof completeDoctorEnrollment>>
