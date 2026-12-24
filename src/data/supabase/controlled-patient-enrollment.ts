import { matchesPatientPhone, patientContinuation, type AdultPatientEnrollment } from './a-patient-continuation'
import type { GetClient } from './client'
import { controlledPatientEnrollmentPath, recoverySessionFromFragment, signupSessionFromFragment } from '../controlled-recovery-url'

export type ControlledPatientEnrollment = ReturnType<typeof controlledPatientEnrollment>
const e164 = /^\+[1-9]\d{7,14}$/

/**
 * Route-scoped, non-persistent Auth client for public patient onboarding.
 * It can establish email/phone confirmation and call the existing enrollment
 * Edge boundary; only the server transaction creates a CareLink role.
 */
export function controlledPatientEnrollment(client: GetClient) {
  let owner: string | null = null
  const continuation = patientContinuation(client, 'portal', () => owner)
  let emailConfirmed = false
  let phoneConfirmed = false
  let recovering = false
  let closed = false
  let used = false
  let pending: Promise<unknown> = Promise.resolve()

  function run<T>(action: () => Promise<T>): Promise<T> {
    const result = pending.then(async () => {
      if (closed) throw new Error('Enrollment unavailable.')
      used = true
      return action()
    })
    pending = result.catch(() => undefined)
    return result
  }

  async function clear() {
    owner = null
    emailConfirmed = false
    phoneConfirmed = false
    recovering = false
    if (used) await client().auth.signOut({ scope: 'local' })
  }

  async function readConfirmedUser() {
    const { data, error } = await client().auth.getUser()
    const user = data.user
    if (error || !user?.id || (owner !== null && owner !== user.id) || user.is_anonymous || !user.email || !user.email_confirmed_at) {
      await clear()
      throw new Error('Confirm the account email before enrollment.')
    }
    owner = user.id
    emailConfirmed = true
    phoneConfirmed = Boolean(user.phone && user.phone_confirmed_at)
    return user
  }

  return {
    signUp(email: string, password: string, origin: string) {
      return run(async () => {
        await clear()
        if (password.length < 10 || !email.trim()) throw new Error('Enter a valid email and a password of at least 10 characters.')
        const redirectTo = new URL(controlledPatientEnrollmentPath, origin).href
        const { data, error } = await client().auth.signUp({
          email: email.trim().toLowerCase(), password,
          options: { emailRedirectTo: redirectTo },
        })
        if (error) throw new Error('Account signup is unavailable.')
        // This workflow requires proof of inbox ownership. A project with email
        // confirmation disabled returns a session and must not continue.
        if (data.session || data.user?.email_confirmed_at) {
          await clear()
          throw new Error('Email confirmation is not required by the Supabase project. Contact the project owner.')
        }
        return { confirmationRequired: true as const }
      })
    },
    resumeEmailConfirmation(fragment: string) {
      return run(async () => {
        const session = signupSessionFromFragment(fragment)
        if (!session) throw new Error('Email confirmation link unavailable.')
        const { error } = await client().auth.setSession(session)
        if (error) { await clear(); throw new Error('Email confirmation link unavailable.') }
        const user = await readConfirmedUser()
        return { phoneConfirmed: Boolean(user.phone && user.phone_confirmed_at) }
      })
    },
    signIn(email: string, password: string) {
      return run(async () => {
        await clear()
        const { error } = await client().auth.signInWithPassword({ email: email.trim(), password })
        if (error) { await clear(); throw new Error('Account authentication failed.') }
        const user = await readConfirmedUser()
        return { phoneConfirmed: Boolean(user.phone && user.phone_confirmed_at) }
      })
    },
    requestRecovery(email: string, origin: string) {
      return run(async () => {
        const redirectTo = new URL(controlledPatientEnrollmentPath, origin).href
        await client().auth.resetPasswordForEmail(email.trim(), { redirectTo })
      })
    },
    resumeRecovery(fragment: string) {
      return run(async () => {
        const session = recoverySessionFromFragment(fragment)
        if (!session) throw new Error('Recovery link unavailable.')
        const { error } = await client().auth.setSession(session)
        if (error) { await clear(); throw new Error('Recovery link unavailable.') }
        await readConfirmedUser()
        recovering = true
      })
    },
    setPassword(password: string) {
      return run(async () => {
        if (!recovering || password.length < 10) throw new Error('Choose a password of at least 10 characters.')
        await readConfirmedUser()
        const { error } = await client().auth.updateUser({ password })
        if (error) throw new Error('Password could not be updated.')
        await readConfirmedUser()
        recovering = false
      })
    },
    requestPhoneChange(phone: string) {
      return run(async () => {
        if (!e164.test(phone.trim())) throw new Error('Enter a phone number in E.164 format.')
        await readConfirmedUser()
        if (phoneConfirmed) throw new Error('This account already has a confirmed phone.')
        const { data, error } = await client().auth.updateUser({ phone: phone.trim() })
        if (error || !data.user) throw new Error('Supabase could not send a phone code. Check provider configuration.')
        if (data.user.phone_confirmed_at) {
          await clear()
          throw new Error('Phone confirmation is not required by the Supabase project. Contact the project owner.')
        }
        return 'code_sent' as const
      })
    },
    verifyPhoneChange(phone: string, code: string) {
      return run(async () => {
        const normalizedPhone = phone.trim()
        if (!e164.test(normalizedPhone) || !/^\d{6}$/.test(code)) throw new Error('Enter the six-digit code sent to this phone.')
        await readConfirmedUser()
        const { error } = await client().auth.verifyOtp({ phone: normalizedPhone, token: code, type: 'phone_change' })
        if (error) throw new Error('The SMS code could not be verified.')
        const user = await readConfirmedUser()
        if (!matchesPatientPhone(user.phone, normalizedPhone) || !user.phone_confirmed_at) {
          await clear()
          throw new Error('Supabase did not confirm this phone number.')
        }
        phoneConfirmed = true
      })
    },
    getIdentity() {
      return run(async () => {
        if (!emailConfirmed || !phoneConfirmed) return null
        const user = await readConfirmedUser()
        return user.phone_confirmed_at ? user.id : null
      }).catch(() => null)
    },
    enroll(requestId: string, input: AdultPatientEnrollment) {
      return run(async () => {
        if (!emailConfirmed || !phoneConfirmed) return { code: 'REGISTRATION_NOT_CONFIRMED' } as const
        const user = await readConfirmedUser()
        if (!user.phone || !user.phone_confirmed_at || !matchesPatientPhone(user.phone, input.phone)) {
          return { code: 'REGISTRATION_NOT_CONFIRMED' } as const
        }
        const result = await continuation(requestId, input)
        if (!('code' in result)) {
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
