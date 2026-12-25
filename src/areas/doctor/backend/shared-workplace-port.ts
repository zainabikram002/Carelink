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

/** Appointment chart actions use an exact-grant RPC. No fallback to the
 * older workplace-only write calls when the C migration is absent.
 * All patient/record authorization is still enforced by A/B and C on the server. */
export function createScopedClinicalPort(api: Pick<Api, 'auth'>, route: CareRoute, ctx: Workplace, doctorUserId: string, rpc: RpcTransport, clock = Date.now, onFailure?: () => void): ClinicalPort {
  async function assertScope(patientId = route.patientId, context?: ClinicalContext) {
    if (route.accessType !== 'appointment' || patientId !== route.patientId ||
      !remainingSeconds(route, ctx.id, clock()) ||
      (context && (context.sessionId !== route.id || context.workplaceId !== ctx.id))) throw new ApiError('FORBIDDEN')
    const actor = await doctorAt(api, ctx, clock())
    if (actor.userId !== doctorUserId || !remainingSeconds(route, ctx.id, clock())) throw new ApiError('FORBIDDEN')
  }
  // Reuse C's existing response parsing, but only allow P0 operations on this
  // route. The existing fictional prescription eligibility gate stays closed.
  const clinical = createClinicalPort(async (name, args = {}) => {
    let action: string
    let payload: unknown
    switch (name) {
      case 'create_medical_record':
        action = String(args.type)
        if (action !== 'consultation' && action !== 'diagnosis') throw new ApiError('FORBIDDEN')
        payload = args.payload
        break
      case 'create_report_review':
        action = 'report_review'
        payload = { recordId: args.record_id, remarks: args.remarks }
        break
      case 'get_active_medications':
        action = 'active_medications'
        payload = {}
        break
      default: throw new ApiError('FORBIDDEN')
    }
    return rpc('c_appointment_clinical_action', {
      patient_id: route.patientId, session_id: route.id, action, payload,
    })
  })
  async function checked<T>(work: () => Promise<T>, patientId?: string, context?: ClinicalContext) {
    try {
      await assertScope(patientId, context)
      const result = await work()
      await assertScope(patientId, context)
      return result
    } catch (error) {
      onFailure?.()
      throw error
    }
  }
  async function disabled(): Promise<never> { throw new ApiError('FORBIDDEN') }
  return {
    consultation: (patientId, draft, context) => checked(() => clinical.consultation(patientId, draft, context), patientId, context),
    diagnosis: (patientId, draft, context) => checked(() => clinical.diagnosis(patientId, draft, context), patientId, context),
    checkPrescription: (patientId) => checked(disabled, patientId),
    prescribe: (patientId) => checked(disabled, patientId),
    listActive: patientId => checked(() => clinical.listActive(patientId), patientId),
    stop: () => checked(disabled),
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
