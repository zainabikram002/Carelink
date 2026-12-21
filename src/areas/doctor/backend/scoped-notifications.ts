import type { Api } from '../../../contract/api'
import type { Workplace } from '../../../contract/types'
import { ApiError } from '../../../contract/errors'
import type { BookingBackend } from '../../booking/backend/rpc'
import { validateDoctorNotifications, type DoctorNotificationPort } from '../notifications'

// The existing A inbox is account-wide. The C view resolves appointment IDs
// only through the server-scoped booking list; never pass global mark-all into
// a workplace inbox. Server RLS/RPCs remain authoritative.
export function createScopedAppointmentNotifications(
  auth: Api['auth'], booking: Pick<BookingBackend, 'listAppointments'>,
  inbox: DoctorNotificationPort, userId: string, workplace: Workplace,
  clock = Date.now,
): DoctorNotificationPort {
  async function assertContext() {
    const session = await auth.getSession()
    if (!session || !Number.isFinite(Date.parse(session.expiresAt)) ||
        Date.parse(session.expiresAt) <= clock()) throw new ApiError('UNAUTHENTICATED')
    const a = session.active
    if (a.role !== 'doctor' || a.accountStatus !== 'active' || a.userId !== userId ||
        a.ctxType !== workplace.type || a.ctxId !== workplace.id) throw new ApiError('FORBIDDEN')
  }
  async function list() {
    await assertContext()
    const visits = await booking.listAppointments()
    if (visits.some(v => v.locationId !== workplace.id || !v.id)) throw new ApiError('FORBIDDEN')
    await assertContext()
    const rows = validateDoctorNotifications(await inbox.list())
    await assertContext()
    const ids = new Set(visits.map(v => v.id))
    return rows.filter(r => r.entityType === 'appointment' && ids.has(r.entityId))
  }
  async function markNotificationRead(id: string) {
    const row = (await list()).find(r => r.id === id)
    if (!row) throw new ApiError('FORBIDDEN')
    if (row.readAt) return
    await assertContext()
    await inbox.markNotificationRead(id)
    await assertContext()
  }
  return {
    list, markNotificationRead,
    async markAllNotificationsRead() {
      const rows = await list()
      // Recheck before each write. Never mark another workplace's notices.
      // A context change or failure may leave a partial, truthful read state.
      for (const row of rows) if (!row.readAt) await markNotificationRead(row.id)
    },
  }
}
