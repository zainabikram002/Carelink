import type { doctorEmergencyActions } from '../../../data/doctor-emergency'
import type { EmergencyPort } from './emergency-port'
import { normalizeEmergencyView } from '../emergency'
import { EmergencyRequestError } from './emergency-port'

type Actions = ReturnType<typeof doctorEmergencyActions>
type Reads = { matchCareLinkId(id: string): Promise<unknown>; load(id: string): Promise<unknown> }

export function createSharedEmergencyPort(actions: Actions, reads: Reads): EmergencyPort {
  return {
    ...actions,
    async matchCareLinkId(id) {
      const result = await reads.matchCareLinkId(id.trim())
      if (!result || typeof result !== 'object' || !('patientRef' in result) || !('maskedRef' in result) ||
        typeof result.patientRef !== 'string' || !result.patientRef.trim() ||
        typeof result.maskedRef !== 'string' || !result.maskedRef.trim()) throw new EmergencyRequestError('Identity could not be confirmed.')
      return { patientRef: result.patientRef, maskedRef: result.maskedRef }
    },
    async load(id) {
      const result = normalizeEmergencyView(await reads.load(id))
      if (result.sessionId !== id) throw new EmergencyRequestError('Session could not be confirmed.')
      return result
    },
  }
}
