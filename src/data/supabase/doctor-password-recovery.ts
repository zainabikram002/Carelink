import type { GetClient } from './client'
import { recoverySessionFromFragment } from '../controlled-recovery-url'

export type DoctorPasswordRecovery = ReturnType<typeof doctorPasswordRecovery>

/** Password recovery only: never assigns a CareLink role or starts enrollment. */
export function doctorPasswordRecovery(client: GetClient, allowedUserId: string) {
  const allowedId = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(allowedUserId)
    ? allowedUserId.toLowerCase()
    : undefined
  let closed = false
  let recoveringUserId: string | undefined
  let used = false
  let pending: Promise<unknown> = Promise.resolve()

  function run<T>(action: () => Promise<T>): Promise<T> {
    const result = pending.then(async () => {
      if (closed) throw new Error('Password recovery is unavailable.')
      return action()
    })
    pending = result.catch(() => undefined)
    return result
  }

  async function verifiedUser(expectedId?: string) {
    const { data, error } = await client().auth.getUser()
    const user = data.user
    if (!allowedId || error || !user || user.id.toLowerCase() !== allowedId || user.is_anonymous || !user.email_confirmed_at ||
        (expectedId && user.id !== expectedId)) {
      await client().auth.signOut({ scope: 'local' })
      recoveringUserId = undefined
      throw new Error('Recovery link unavailable.')
    }
    return user
  }

  return {
    request(email: string, origin: string) {
      return run(async () => {
        if (!allowedId || !email.trim()) throw new Error('Recovery is unavailable for this account.')
        const redirectTo = new URL('/recover/doctor', origin).href
        await client().auth.resetPasswordForEmail(email.trim(), { redirectTo })
      })
    },
    resume(fragment: string) {
      return run(async () => {
        const session = recoverySessionFromFragment(fragment)
        if (!session) throw new Error('Recovery link unavailable.')
        used = true
        const { error } = await client().auth.setSession(session)
        if (error) {
          await client().auth.signOut({ scope: 'local' })
          throw new Error('Recovery link unavailable.')
        }
        const user = await verifiedUser(allowedId)
        recoveringUserId = user.id
      })
    },
    setPassword(password: string) {
      return run(async () => {
        if (!recoveringUserId || password.length < 10) {
          throw new Error('Use the verified recovery link and choose a password of at least 10 characters.')
        }
        const before = await verifiedUser(recoveringUserId)
        const { error } = await client().auth.updateUser({ password })
        if (error) throw new Error('Password could not be updated.')
        await verifiedUser(before.id)
        recoveringUserId = undefined
        await client().auth.signOut({ scope: 'local' })
      })
    },
    async close() {
      closed = true
      await pending
      if (used) await client().auth.signOut({ scope: 'local' }).catch(() => undefined)
      recoveringUserId = undefined
    },
  }
}
