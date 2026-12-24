import type { GetClient } from './client'

export type PreEnrollmentPhoneAuthErrorCode =
  | 'sign_in_failed'
  | 'email_unconfirmed'
  | 'phone_invalid'
  | 'phone_send_failed'
  | 'phone_confirmation_required'
  | 'otp_invalid'
  | 'phone_not_confirmed'
  | 'not_signed_in'
  | 'session_cleanup_failed'

export class PreEnrollmentPhoneAuthError extends Error {
  constructor(readonly code: PreEnrollmentPhoneAuthErrorCode) {
    super(code)
  }
}

export type PreEnrollmentPhoneAuth = ReturnType<typeof supabasePreEnrollmentPhoneAuth>

const e164 = /^\+[1-9]\d{7,14}$/

export function supabasePreEnrollmentPhoneAuth(client: GetClient) {
  async function clearTemporarySession(auth = client().auth) {
    const { error } = await auth.signOut({ scope: 'local' })
    if (error) throw new PreEnrollmentPhoneAuthError('session_cleanup_failed')
  }

  async function signedInUser() {
    const { data, error } = await client().auth.getUser()
    if (error || !data.user || data.user.is_anonymous) {
      throw new PreEnrollmentPhoneAuthError('not_signed_in')
    }
    if (!data.user.email_confirmed_at) {
      throw new PreEnrollmentPhoneAuthError('email_unconfirmed')
    }
    return data.user
  }

  return {
    async signIn(email: string, password: string) {
      const auth = client().auth
      await clearTemporarySession(auth)
      const { data, error } = await auth.signInWithPassword({ email: email.trim(), password })
      if (error || !data.user || data.user.is_anonymous) {
        await clearTemporarySession(auth)
        throw new PreEnrollmentPhoneAuthError('sign_in_failed')
      }
      if (!data.user.email_confirmed_at) {
        await clearTemporarySession(auth)
        throw new PreEnrollmentPhoneAuthError('email_unconfirmed')
      }
      const phoneConfirmed = Boolean(data.user.phone && data.user.phone_confirmed_at)
      if (phoneConfirmed) await clearTemporarySession(auth)
      return { phoneConfirmed }
    },

    async requestPhoneChange(phone: string) {
      const normalizedPhone = phone.trim()
      if (!e164.test(normalizedPhone)) throw new PreEnrollmentPhoneAuthError('phone_invalid')
      const user = await signedInUser()
      if (user.phone === normalizedPhone && user.phone_confirmed_at) {
        await clearTemporarySession()
        return 'already_verified' as const
      }

      const { data, error } = await client().auth.updateUser({ phone: normalizedPhone })
      if (error || !data.user) throw new PreEnrollmentPhoneAuthError('phone_send_failed')

      // With phone confirmations disabled, Supabase can apply a phone update
      // immediately. Never represent that result as OTP verification.
      if (data.user.phone === normalizedPhone && data.user.phone_confirmed_at) {
        await clearTemporarySession()
        throw new PreEnrollmentPhoneAuthError('phone_confirmation_required')
      }
      return 'code_sent' as const
    },

    async verifyPhoneChange(phone: string, code: string) {
      const normalizedPhone = phone.trim()
      if (!e164.test(normalizedPhone)) throw new PreEnrollmentPhoneAuthError('phone_invalid')
      if (!/^\d{6}$/.test(code)) throw new PreEnrollmentPhoneAuthError('otp_invalid')
      await signedInUser()

      const { error } = await client().auth.verifyOtp({
        phone: normalizedPhone,
        token: code,
        type: 'phone_change',
      })
      if (error) throw new PreEnrollmentPhoneAuthError('otp_invalid')

      const user = await signedInUser()
      if (user.phone !== normalizedPhone || !user.phone_confirmed_at) {
        await clearTemporarySession()
        throw new PreEnrollmentPhoneAuthError('phone_not_confirmed')
      }
      await clearTemporarySession()
      return true
    },

    async signOut() {
      await clearTemporarySession()
    },
  }
}
