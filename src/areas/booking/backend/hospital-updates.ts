import type { ModuleA } from '../../../contract/api'
import { ApiError } from '../../../contract/errors'
import type { RpcTransport } from './rpc'

type UpdateType = 'booked' | 'cancelled' | 'completed' | 'no_show'
export type HospitalBookingUpdate = { id: string; type: UpdateType; createdAt: string; read: boolean }
export type HospitalBookingUpdatePage = { hospitalId: string; updates: HospitalBookingUpdate[]; hasMore: boolean }
const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
function deny(): never { throw new ApiError('FORBIDDEN') }
function object(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return deny()
  return value as Record<string, unknown>
}
function parse(value: unknown, hospitalId: string): HospitalBookingUpdatePage {
  const page = object(value)
  if (page.hospitalId !== hospitalId || typeof page.hasMore !== 'boolean' ||
      !Array.isArray(page.updates) || page.updates.length > 100 ||
      (page.hasMore && page.updates.length !== 100)) return deny()
  const updates = page.updates.map(value => {
    const v = object(value)
    if (typeof v.id !== 'string' || !uuid.test(v.id) ||
        (v.type !== 'booked' && v.type !== 'cancelled' && v.type !== 'completed' && v.type !== 'no_show') ||
        typeof v.createdAt !== 'string' || !Number.isFinite(Date.parse(v.createdAt)) ||
        typeof v.read !== 'boolean') return deny()
    // Only project the approved metadata, never arbitrary server fields.
    return { id: v.id, type: v.type, createdAt: new Date(v.createdAt).toISOString(), read: v.read } as HospitalBookingUpdate
  })
  if (new Set(updates.map(v => v.id)).size !== updates.length) return deny()
  return { hospitalId, updates, hasMore: page.hasMore }
}

// D may mount this in the hospital shell after the A/D contract review.
// Never pass a caller-selected user or hospital to the SQL RPC.
export function createHospitalBookingUpdates(auth: ModuleA['auth'], rpc: RpcTransport,
  userId: string, hospitalId: string, clock = Date.now) {
  async function check() {
    const session = await auth.getSession()
    if (!session || !(Date.parse(session.expiresAt) > clock())) throw new ApiError('UNAUTHENTICATED')
    const a = session.active
    if (!uuid.test(userId) || !uuid.test(hospitalId) || a.userId !== userId ||
        a.role !== 'hospital_admin' || a.accountStatus !== 'active' ||
        a.ctxType !== 'hospital' || a.ctxId !== hospitalId) deny()
  }
  return {
    async list(beforeId?: string): Promise<HospitalBookingUpdatePage> {
      if (beforeId !== undefined && !uuid.test(beforeId)) return deny()
      await check()
      const { data, error } = await rpc('c_list_hospital_booking_updates', { p_before: beforeId ?? null })
      if (error) deny()
      await check()
      return parse(data, hospitalId)
    },
    async markRead(id: string) {
      if (!uuid.test(id)) return deny()
      await check()
      const { data, error } = await rpc('c_mark_hospital_booking_update_read', { p_id: id })
      if (error || data !== true) deny()
      await check()
    },
  }
}
