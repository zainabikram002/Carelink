import type { ModuleA } from '../../contract/api'
import { z } from 'zod'
import type { Site } from '../../contract/enums'
import { ApiError } from '../../contract/errors'
import type { GetClient } from './client'

const uuid = z.string().uuid()
const feed = z.object({
  hospitalId: uuid, hasMore: z.boolean(),
  updates: z.array(z.object({
    id: uuid, type: z.literal('emergency.open'), createdAt: z.string().datetime({ offset: true }), read: z.boolean(),
  }).strict()).max(100),
}).strict()

type Scope = { userId: string; hospitalId: string }
export function hospitalEmergencies(client: GetClient, site: Site, auth: ModuleA['auth']) {
  async function check(scope: Scope) {
    if (site !== 'admin') throw new ApiError('FORBIDDEN')
    const session = await auth.getSession()
    const actor = session?.active
    if (!session || !(Date.parse(session.expiresAt)>Date.now()) || actor?.role !== 'hospital_admin' ||
        actor.accountStatus !== 'active' || actor.ctxType !== 'hospital' ||
        actor.userId !== scope.userId || actor.ctxId !== scope.hospitalId) throw new ApiError('FORBIDDEN')
  }
  return {
    async list(expected: Scope, before?: string) {
      const scope = { ...expected }
      await check(scope)
      if (before !== undefined && !uuid.safeParse(before).success)
        throw new ApiError('FORBIDDEN')
      const { data,error } = await client().rpc('a_list_hospital_emergency_updates', { p_before: before ?? null })
      await check(scope)
      const page = feed.safeParse(data)
      if (error || !page.success || page.data.hospitalId !== scope.hospitalId) throw new ApiError('FORBIDDEN')
      return page.data
    },
    async markRead(expected: Scope, id: string) {
      const scope = { ...expected }
      await check(scope)
      if (!uuid.safeParse(id).success) throw new ApiError('FORBIDDEN')
      const { data,error } = await client().rpc('a_mark_hospital_emergency_update_read', { p_id: id })
      await check(scope)
      if (error || data !== true) throw new ApiError('FORBIDDEN')
      return true
    },
  }
}
