import { z } from 'zod'
import { patientContinuation, patientEnrollmentIdentity, type AdultPatientEnrollment } from './a-patient-continuation'
import type { GetClient } from './client'

import { controlledPatientEnrollmentPath, recoverySessionFromFragment } from '../controlled-recovery-url'

export type ControlledPatientEnrollment = ReturnType<typeof controlledPatientEnrollment>

/**
 * This adapter exclusively owns a non-persistent Supabase Auth client.
 * It never grants a CareLink role and cannot access the normal Portal client.
 * The existing server enrollment function remains the only registration authority.
 */
export function controlledPatientEnrollment(client: GetClient, allowedUserId: string) {
  const validId = z.string().uuid().safeParse(allowedUserId).success
  const identity = patientEnrollmentIdentity(client, 'portal', allowedUserId)
  const continuation = patientContinuation(client, 'portal', allowedUserId)
  let ready = false
  let recovering = false
  let closed = false
  let used = false
  let pending: Promise<unknown> = Promise.resolve()

  function run<T>(action: () => Promise<T>): Promise<T> {
    const result = pending.then(async () => {
      if (closed || !validId) throw new Error('Enrollment unavailable.')
      used = true
      return action()
    })
    pending = result.catch(() => undefined)
    return result
  }

  async function clear() {
    ready = false
    recovering = false
    if (used) await client().auth.signOut({ scope: 'local' })
  }

  async function requireIdentity() {
    const id = await identity()
    if (!id || id.toLowerCase() !== allowedUserId.toLowerCase()) {
      await clear()
      throw new Error('The confirmed account is not eligible for this enrollment.')
    }
    return id
  }

  return {
    requestRecovery(email: string, origin: string) {
      return run(async () => {
        const redirectTo = new URL(controlledPatientEnrollmentPath, origin).href
        // Do not disclose whether the supplied address exists or is allowlisted.
        // Email ownership is established by the native, expiring recovery link.
        await client().auth.resetPasswordForEmail(email.trim(), { redirectTo })
      })
    },
    resumeRecovery(fragment: string) {
      return run(async () => {
        const session = recoverySessionFromFragment(fragment)
        if (!session) throw new Error('Recovery link unavailable.')
        const { error } = await client().auth.setSession(session)
        if (error) { await clear(); throw new Error('Recovery link unavailable.') }
        await requireIdentity()
        recovering = true
      })
    },
    setPassword(password: string) {
      return run(async () => {
        if (!recovering || password.length < 10) throw new Error('Recover your account first and choose a password of at least 10 characters.')
        await requireIdentity()
        const { error } = await client().auth.updateUser({ password })
        if (error) throw new Error('Password could not be updated.')
        await requireIdentity()
        recovering = false
        ready = true
      })
    },
    signIn(email: string, password: string) {
      return run(async () => {
        await clear()
        const { error } = await client().auth.signInWithPassword({ email: email.trim(), password })
        if (error) { await clear(); throw new Error('Account authentication failed.') }
        await requireIdentity()
        ready = true
      })
    },
    getIdentity() {
      return run(async () => ready ? requireIdentity() : null).catch(() => null)
    },
    enroll(requestId: string, input: AdultPatientEnrollment) {
      return run(async () => {
        if (!ready) return { code: 'REGISTRATION_UNAVAILABLE' } as const
        await requireIdentity()
        const result = await continuation(requestId, input)
        if (!('code' in result)) {
          // A committed receipt must still be shown even if remote sign-out fails.
          // The temporary session is discarded and cannot be used again.
          await clear().catch(() => undefined)
          closed = true
        }
        return result
      }).catch(() => ({ code: 'REGISTRATION_UNAVAILABLE' } as const))
    },
    async close() {
      closed = true
      await pending
      await clear().catch(() => undefined)
    },
  }
}
