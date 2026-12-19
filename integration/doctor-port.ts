// Type-only check against Fatima's actual draft, inside the isolated snapshot.
import type { EmergencyPort } from '../src/areas/doctor/backend/emergency-port'
import type { createDoctorEmergencyActions } from '../src/data'

type Owned = Omit<EmergencyPort, 'matchCareLinkId' | 'load'>
type Compatible<T extends Owned> = T
export type IntegratedActions = Compatible<ReturnType<typeof createDoctorEmergencyActions>>
