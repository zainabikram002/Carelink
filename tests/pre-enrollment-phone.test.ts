import { afterEach, expect, test, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { GetClient } from '../src/data/supabase/client'
import { supabasePreEnrollmentPhoneAuth } from '../src/data/supabase/pre-enrollment-phone'

const baseUser = { id: '00000000-0000-4000-8000-000000000001', email: 'test@example.invalid',
  email_confirmed_at: '2026-12-24T00:00:00Z', phone: null, phone_confirmed_at: null, is_anonymous: false }
function fixture(overrides: Record<string, unknown> = {}) {
  const auth = {
    signOut: vi.fn(async () => ({ error: null })),
    signInWithPassword: vi.fn(async () => ({ data: { user: baseUser }, error: null })),
    getUser: vi.fn(async () => ({ data: { user: baseUser }, error: null })),
    updateUser: vi.fn(async () => ({ data: { user: { ...baseUser, phone: '+923001234567' } }, error: null })),
    verifyOtp: vi.fn(async () => ({ data: { user: { ...baseUser, phone: '+923001234567', phone_confirmed_at: '2026-12-24T00:01:00Z' } }, error: null })),
    ...overrides,
  }
  const client = (() => ({ auth }) as unknown as SupabaseClient) as GetClient
  return { auth, adapter: supabasePreEnrollmentPhoneAuth(client) }
}

afterEach(() => vi.restoreAllMocks())

test('requests a phone-change OTP and keeps only the temporary session for verification', async () => {
  const { auth, adapter } = fixture()
  await expect(adapter.requestPhoneChange('+923001234567')).resolves.toBe('code_sent')
  expect(auth.updateUser).toHaveBeenCalledWith({ phone: '+923001234567' })
  expect(auth.signOut).not.toHaveBeenCalled()
})

test('verifies with phone_change and clears only the temporary local session', async () => {
  const confirmed = { ...baseUser, phone: '+923001234567', phone_confirmed_at: '2026-12-24T00:01:00Z' }
  const { auth, adapter } = fixture({
    getUser: vi.fn().mockResolvedValueOnce({ data: { user: baseUser }, error: null })
      .mockResolvedValueOnce({ data: { user: confirmed }, error: null }),
  })
  await expect(adapter.verifyPhoneChange('+923001234567', '123456')).resolves.toBe(true)
  expect(auth.verifyOtp).toHaveBeenCalledWith({ phone: '+923001234567', token: '123456', type: 'phone_change' })
  expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
})

test('clears the temporary session for an already-confirmed identity', async () => {
  const confirmed = { ...baseUser, phone: '+923001234567', phone_confirmed_at: '2026-12-24T00:01:00Z' }
  const { auth, adapter } = fixture({ signInWithPassword: vi.fn(async () => ({ data: { user: confirmed }, error: null })) })
  await expect(adapter.signIn(confirmed.email, 'fictional-password')).resolves.toEqual({ phoneConfirmed: true })
  expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
})

test('explicit sign out is local and cannot sign out another Supabase client session', async () => {
  const { auth, adapter } = fixture()
  await adapter.signOut()
  expect(auth.signOut).toHaveBeenCalledExactlyOnceWith({ scope: 'local' })
})
