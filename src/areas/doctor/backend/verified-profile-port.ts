import { z } from 'zod'
import type { Api } from '../../../contract/api'
import { ApiError, errorMessages, type ErrorCode } from '../../../contract/errors'
import { requestStatuses, verificationStatuses } from '../../../contract/enums'
import type { RoleContext } from '../../../contract/types'
import type { RpcTransport } from '../../booking/backend/rpc'
import { hasClinicRegistration } from '../onboarding'
import { createSharedDoctorProfilePort } from './shared-profile-port'

const uuid = z.string().uuid()
const name = z.string().min(1)
const request = z.object({
  id: uuid, kind: z.enum(['affiliation', 'clinic']), workplaceId: uuid.optional(),
  locationName: name, status: z.enum(requestStatuses),
  requestedBy: z.enum(['doctor', 'hospital']).optional(), inviteAccepted: z.boolean().optional(),
  note: z.string().optional(),
}).strict()
const location = z.object({ id: uuid, name, type: z.enum(['hospital', 'clinic']) }).strict()
const hospital = z.object({ id: uuid, name }).strict()
const workspace = z.object({
  doctorId: uuid, userId: uuid,
  profile: z.object({
    fullName: name, email: name, registrationNumber: name, phone: z.string().nullable(),
    qualification: z.string().nullable(), specialty: z.string().nullable(),
    yearsExperience: z.number().int().min(0).max(80).nullable(),
    licenceStatus: z.enum(verificationStatuses).nullable(), accountActive: z.literal(true),
    requests: z.array(request),
  }).strict(),
  locations: z.array(location),
  hospitals: z.array(hospital),
}).strict().superRefine((value, ctx) => {
  // A malformed projection cannot establish a convenient client-side approval.
  const unique = (ids: string[]) => new Set(ids).size === ids.length
  if (!unique(value.profile.requests.map(r => r.id)) ||
      !unique(value.locations.map(r => r.id)) || !unique(value.hospitals.map(r => r.id)) ||
      value.locations.length > 0 && value.profile.licenceStatus !== 'approved' ||
      value.locations.some(l => !value.profile.requests.some(r =>
        r.kind === (l.type === 'hospital' ? 'affiliation' : 'clinic') &&
        r.status === 'approved' && r.workplaceId === l.id))) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Invalid workplace projection' })
  }
})

type Expected = Pick<RoleContext, 'userId' | 'ctxType' | 'ctxId'>

/** All live reads and actions are scoped to the current signed-in doctor. The
 * projection is not an access grant; A and D must authorize every subsequent
 * workplace switch, request, booking and clinical operation. */
export async function verifiedDoctorDirectory(api: Pick<Api, 'auth' | 'affiliations'>, rpc: RpcTransport, expected: Expected, clock = Date.now) {
  async function check() {
    const session = await api.auth.getSession()
    const actor = session?.active
    if (!session || !actor || actor.role !== 'doctor' || actor.accountStatus !== 'active' ||
        actor.userId !== expected.userId || actor.ctxType !== expected.ctxType || actor.ctxId !== expected.ctxId ||
        !Number.isFinite(Date.parse(session.expiresAt)) || Date.parse(session.expiresAt) <= clock()) throw new ApiError('FORBIDDEN')
  }
  async function read() {
    await check()
    const { data, error } = await rpc('c_get_my_doctor_workspace')
    if (error) throw new ApiError(error.message && Object.hasOwn(errorMessages, error.message) ? error.message as ErrorCode : 'FORBIDDEN')
    const parsed = workspace.safeParse(data)
    if (!parsed.success || parsed.data.userId !== expected.userId) throw new ApiError('FORBIDDEN')
    await check()
    return parsed.data
  }
  async function checked<T>(run: () => Promise<T>): Promise<T> {
    await check()
    const value = await run()
    await check()
    return value
  }
  const snapshot = await read()
  const d = api.affiliations
  return {
    doctor: { id: snapshot.doctorId },
    locations: snapshot.locations,
    clinicRegistered: hasClinicRegistration(snapshot.profile.requests),
    requests: snapshot.profile.requests,
    profile: createSharedDoctorProfilePort({
      ...d,
      submitAffiliationRequest: (id, info) => checked(() => d.submitAffiliationRequest(id, info)),
      respondAffiliationInfo: (id, info) => checked(() => d.respondAffiliationInfo(id, info)),
      withdrawRequest: (kind, id) => checked(() => d.withdrawRequest(kind, id)),
      acceptHospitalInvite: id => checked(() => d.acceptHospitalInvite(id)),
      submitClinicApplication: payload => checked(() => d.submitClinicApplication(payload)),
    }, {
      getProfile: async () => (await read()).profile,
      listHospitals: async () => (await read()).hospitals,
    }),
  }
}
