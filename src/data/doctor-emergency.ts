import type { ModuleA } from '../contract/api'
import { ApiError } from '../contract/errors'
import { emergencyDeclaration } from '../contract/schemas'
import type { EmergencyDeclaration, RecordType } from '../contract/types'

interface FollowUp {
  expandPrivate(id: string, category: RecordType, reason: string, password: string): Promise<unknown>
  submitOutcome(id: string, note: string): Promise<void>
}

function recordType(value: string): value is RecordType {
  return ['consultation', 'diagnosis', 'prescription', 'lab', 'imaging', 'review'].includes(value)
}

// A-owned subset of C's draft EmergencyPort. Identity matching and filtered
// clinical views remain separate dependencies. Never manufacture acknowledgement.
export function doctorEmergencyActions(
  api: Pick<ModuleA, 'auth' | 'access' | 'healthCard'>,
  followUp: FollowUp,
  requestPassword: () => Promise<string | null>,
) {
  async function workplace() {
    const session = await api.auth.getSession()
    const actor = session?.active
    if (!actor || actor.role !== 'doctor' || actor.accountStatus !== 'active' || !actor.ctxType) {
      throw new ApiError('FORBIDDEN')
    }
    return { type: actor.ctxType, id: actor.ctxId }
  }
  return {
    async resolveQr(token: string) {
      await workplace()
      const { patientRef } = await api.healthCard.resolveHealthCardToken(token.trim())
      if (!patientRef) throw new ApiError('IDENTITY_MISMATCH')
      // The display suffix identifies the temporary scan, never a patient or card number.
      return { patientRef, maskedRef: 'Scan …' + patientRef.slice(-4) }
    },
    async open(input: Omit<EmergencyDeclaration, 'ctx'>) {
      const checked = emergencyDeclaration.safeParse({ ...input, ctx: await workplace() })
      if (!checked.success) throw new ApiError('VALIDATION_FAILED')
      const session = await api.access.openEmergency(checked.data)
      if (!session.id || !session.patientId || session.type !== 'emergency' || session.scope !== 'summary' ||
          session.ctx.type !== checked.data.ctx.type || session.ctx.id !== checked.data.ctx.id) {
        throw new ApiError('FORBIDDEN')
      }
      return { sessionId: session.id, patientRef: session.patientId }
    },
    async expandShared(id: string, reason: string) {
      await api.access.expandEmergencyAccess(id, 'shared', reason.trim())
    },
    async expandPrivate(id: string, category: string, reason: string) {
      if (!recordType(category)) throw new ApiError('VALIDATION_FAILED')
      await workplace()
      const password = await requestPassword()
      if (!password) throw new ApiError('REAUTH_REQUIRED')
      await followUp.expandPrivate(id, category, reason.trim(), password)
    },
    end: (id: string) => api.access.endAccessSession(id),
    outcome: (id: string, note: string) => followUp.submitOutcome(id, note.trim()),
  }
}
