import { z } from 'zod'
import { accessTypes } from '../../contract/enums'
import { ApiError, errorMessages, type ErrorCode } from '../../contract/errors'
import type { AccessActivity } from '../../contract/types'
import type { GetClient } from './client'

const timestamp = z.string().datetime({ offset: true })
const activity = z.array(z.object({
  id: z.string().uuid(),
  doctor: z.string().min(1),
  organization: z.string().min(1),
  type: z.enum(accessTypes),
  startedAt: timestamp,
  endedAt: timestamp.nullable(),
  openedCount: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
}).strict().refine(row => row.endedAt === null || Date.parse(row.endedAt) >= Date.parse(row.startedAt)))
  .refine(rows => new Set(rows.map(row => row.id)).size === rows.length)

export const readPatientAccessActivity = (client: GetClient) => async (): Promise<AccessActivity[]> => {
  // No patient ID or actor supplied by the caller. The database binds its own
  // authenticated patient context. No result cache or fallback to mock records.
  const { data, error } = await client().rpc('a_get_my_access_activity')
  if (error) throw new ApiError(Object.hasOwn(errorMessages, error.message) ? error.message as ErrorCode : 'FORBIDDEN')
  const parsed = activity.safeParse(data)
  if (!parsed.success) throw new ApiError('FORBIDDEN')
  return parsed.data
}
