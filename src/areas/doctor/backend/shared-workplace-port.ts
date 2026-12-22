import { createPatientReadPort } from './patient-read-port'
import type { Api } from '../../../contract/api'
import { ApiError } from '../../../contract/errors'
import type { AccessSession, Workplace } from '../../../contract/types'
import { remainingSeconds, type CareRoute } from '../clinical'
import type { ClinicalPort } from './clinical-port'
import { createClinicalPort } from './clinical-port'
import type { RpcTransport } from '../../booking/backend/rpc'
import type { ClinicalContext } from '../clinical-actions'
import { createSignedReportFilePort, type ReportAttachmentTransport } from './report-file-port'

type AuthAccess = Pick<Api, 'auth' | 'access'>
async function doctorAt(api: Pick<Api, 'auth'>, ctx: Workplace, now: number) {
  const session = await api.auth.getSession()
  if (!session || !Number.isFinite(Date.parse(session.expiresAt)) || Date.parse(session.expiresAt) <= now) throw new ApiError('UNAUTHENTICATED')
  const actor = session.active
  if (actor.role !== 'doctor' || actor.accountStatus !== 'active' || actor.ctxType !== ctx.type || actor.ctxId !== ctx.id) throw new ApiError('FORBIDDEN')
  return actor
}

/** The server decides eligibility, session opening and time limits. */
export async function openBookedAppointment(api: AuthAccess, appointmentId: string, expectedPatient: string, ctx: Workplace, clock = Date.now, expectedDoctorUserId?: string): Promise<AccessSession> {
  const actor = await doctorAt(api, ctx, clock())
  if (expectedDoctorUserId !== undefined && actor.userId !== expectedDoctorUserId) throw new ApiError('FORBIDDEN')
  const result = await api.access.requestAccess(appointmentId, 'appointment', 'Scheduled consultation', ctx)
  const current = await doctorAt(api, ctx, clock())
  if (current.userId !== actor.userId || !result || typeof result !== 'object' || !('type' in result) || result.type !== 'appointment' ||
    result.patientId !== expectedPatient || result.doctorUserId !== actor.userId || result.scope !== 'shared' ||
    !result.id || result.ctx?.type !== ctx.type || result.ctx?.id !== ctx.id ||
    !Number.isFinite(Date.parse(result.expiresAt)) || Date.parse(result.expiresAt) <= clock()) throw new ApiError('FORBIDDEN')
  return result
}

/** C rich clinical UI + shared B record mutation; no new table or client actor.
 * The route is a display guard, NOT authorization. All calls require A/B server guards. */
export function createScopedClinicalPort(api: Pick<Api, 'auth' | 'records'>, route: CareRoute, ctx: Workplace, doctorUserId: string, rpc: RpcTransport, clock = Date.now, onFailure?: () => void): ClinicalPort {
  async function assertScope(patientId = route.patientId, context?: ClinicalContext) {
    if (route.accessType !== 'appointment' || patientId !== route.patientId ||
      !remainingSeconds(route, ctx.id, clock()) ||
      (context && (context.sessionId !== route.id || context.workplaceId !== ctx.id))) throw new ApiError('FORBIDDEN')
    const actor = await doctorAt(api, ctx, clock())
    if (actor.userId !== doctorUserId) throw new ApiError('FORBIDDEN')
    return actor
  }
  const clinical = createClinicalPort(rpc)
  async function checked<T>(work: () => Promise<T>, patientId?: string, context?: ClinicalContext) {
    try {
      const before = await assertScope(patientId, context)
      const result = await work()
      const after = await assertScope(patientId, context)
      if (before.userId !== after.userId) throw new ApiError('FORBIDDEN')
      return result
    } catch (error) {
      onFailure?.()
      throw error
    }
  }
  return {
    async consultation(patientId, draft, context) {
      await checked(async () => { const result = await api.records.createMedicalRecord(patientId, 'consultation', draft, ctx); if (!result?.id) throw new Error('Save could not be confirmed.') }, patientId, context)
    },
    async diagnosis(patientId, draft, context) {
      await checked(async () => { const result = await api.records.createMedicalRecord(patientId, 'diagnosis', draft, ctx); if (!result?.id) throw new Error('Save could not be confirmed.') }, patientId, context)
    },
    checkPrescription: (patientId, drug, dose) => checked(() => clinical.checkPrescription(patientId, drug, dose), patientId),
    prescribe: (patientId, draft, reason) => checked(() => clinical.prescribe(patientId, draft, reason), patientId),
    listActive: patientId => checked(() => clinical.listActive(patientId), patientId),
    stop: (id, reason) => checked(() => clinical.stop(id, reason)),
    review: (id, remarks) => checked(() => clinical.review(id, remarks)),
  }
}


/** Only expose P0 chart and detail reads. Check identity on both sides of the RPC. */
export function createScopedPatientReads(api: Pick<Api, 'auth'>, route: CareRoute, ctx: Workplace, doctorUserId: string, rpc: RpcTransport, clock = Date.now) {
  const reads = createPatientReadPort(rpc, route, clock)
  async function checked<T>(load: () => Promise<T>) {
    const actor = await doctorAt(api, ctx, clock())
    if (actor.userId !== doctorUserId || route.accessType !== 'appointment' || !remainingSeconds(route, ctx.id, clock())) throw new ApiError('FORBIDDEN')
    const data = await load()
    const current = await doctorAt(api, ctx, clock())
    if (current.userId !== actor.userId || !remainingSeconds(route, ctx.id, clock())) throw new ApiError('FORBIDDEN')
    return data
  }
  return {
    chart: () => checked(reads.chart),
    loadRecordDetail: (id: string) => checked(() => reads.loadRecordDetail(id)),
  }
}

/** Optional doctor report viewer. No patient/emergency transport fallback.
 * A/B still authorize each metadata/signing request and must keep live downloads gated. */
export function createScopedAppointmentReportFiles(api: Pick<Api, 'auth'>, route: CareRoute, ctx: Workplace, doctorUserId: string, transport: ReportAttachmentTransport, storageOrigin: string, clock = Date.now, request: typeof fetch = fetch) {
  async function checkScope() {
    if (route.accessType !== 'appointment' || !remainingSeconds(route, ctx.id, clock())) throw new ApiError('FORBIDDEN')
    const actor = await doctorAt(api, ctx, clock())
    if (actor.userId !== doctorUserId || !remainingSeconds(route, ctx.id, clock())) throw new ApiError('FORBIDDEN')
  }
  async function checked<T>(work: () => Promise<T>) {
    await checkScope()
    const result = await work()
    await checkScope()
    return result
  }
  return createSignedReportFilePort({
    listAuthorizedAttachments: scope => checked(() => transport.listAuthorizedAttachments(scope)),
    getSignedFileUrl: (id, scope) => checked(() => transport.getSignedFileUrl(id, scope)),
  }, route, storageOrigin, clock, request)
}
