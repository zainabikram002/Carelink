import { ApiError, errorMessages, type ErrorCode } from '../../contract/errors'
import type { UUID } from '../../contract/types'
import type { GetClient } from './client'

function failure(message: unknown) {
  return new ApiError(typeof message === 'string' && Object.hasOwn(errorMessages, message)
    ? message as ErrorCode : 'FORBIDDEN')
}

async function rpc<T>(getClient: GetClient, name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await getClient().rpc(name, args)
  if (error) throw failure(error.message)
  if (data === null) throw new ApiError('FORBIDDEN')
  return data as T
}

/** B-owned emergency projections. A's RPC rechecks the current doctor login
 * and emergency scope; callers cannot choose a patient or workplace. */
export function createSupabaseBEmergencyReads(getClient: GetClient) {
  return {
    load: (sessionId: UUID) => rpc<unknown>(getClient, 'b_get_emergency_view', { p_session_id: sessionId }),
    recordDetail: (sessionId: UUID, recordId: UUID) => rpc<unknown>(getClient,
      'b_get_emergency_record_detail', { p_session_id: sessionId, p_record_id: recordId }),
  }
}
