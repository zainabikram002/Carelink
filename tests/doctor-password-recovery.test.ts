import { describe, expect, it, vi } from 'vitest'
import { doctorPasswordRecovery } from '../src/data/supabase/doctor-password-recovery'
import type { GetClient } from '../src/data/supabase/client'

const user = { id: '46000000-0000-4000-8000-000000000001', email: 'doctor@example.invalid',
  email_confirmed_at: '2026-12-24T00:00:00Z', is_anonymous: false }
const fragment = '#access_token=access&refresh_token=refresh&type=recovery'

function fixture(allowedUserId = user.id) {
  const auth = {
    resetPasswordForEmail: vi.fn(async () => ({ error: null })),
    setSession: vi.fn(async () => ({ error: null })),
    getUser: vi.fn(async () => ({ data: { user }, error: null })),
    updateUser: vi.fn(async () => ({ error: null })),
    signOut: vi.fn(async () => ({ error: null })),
    signUp: vi.fn(),
  }
  const rpc = vi.fn()
  const client = (() => ({ auth, rpc })) as unknown as GetClient
  return { auth, rpc, recovery: doctorPasswordRecovery(client, allowedUserId) }
}

describe('existing doctor identity password recovery', () => {
  it('requests the native recovery email with generic account-existence behavior', async () => {
    const { auth, rpc, recovery } = fixture()
    await recovery.request(' doctor@example.invalid ', 'https://portal.example')
    expect(auth.resetPasswordForEmail).toHaveBeenCalledExactlyOnceWith('doctor@example.invalid',
      { redirectTo: 'https://portal.example/recover/doctor' })
    expect(auth.signUp).not.toHaveBeenCalled()
    expect(rpc).not.toHaveBeenCalled()
    await recovery.close()
  })

  it('sets a password only after a confirmed non-anonymous native recovery session', async () => {
    const { auth, rpc, recovery } = fixture()
    await recovery.resume(fragment)
    expect(auth.setSession).toHaveBeenCalledExactlyOnceWith({ access_token: 'access', refresh_token: 'refresh' })
    await recovery.setPassword('Unique-doctor-password-2026')
    expect(auth.updateUser).toHaveBeenCalledExactlyOnceWith({ password: 'Unique-doctor-password-2026' })
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
    expect(rpc).not.toHaveBeenCalled()
    await expect(recovery.setPassword('Unique-doctor-password-2026')).rejects.toThrow()
  })

  it.each([
    ['invalid recovery type', '#access_token=a&refresh_token=b&type=invite'],
    ['missing refresh token', '#access_token=a&type=recovery'],
  ])('rejects %s without updating a password', async (_name, invalidFragment) => {
    const { auth, recovery } = fixture()
    await expect(recovery.resume(invalidFragment)).rejects.toThrow()
    await expect(recovery.setPassword('Unique-doctor-password-2026')).rejects.toThrow()
    expect(auth.updateUser).not.toHaveBeenCalled()
  })

  it('fails closed for unconfirmed or anonymous Auth identities', async () => {
    const { auth, recovery } = fixture()
    auth.getUser.mockResolvedValue({ data: { user: { ...user, email_confirmed_at: null } }, error: null } as never)
    await expect(recovery.resume(fragment)).rejects.toThrow()
    await expect(recovery.setPassword('Unique-doctor-password-2026')).rejects.toThrow()
    expect(auth.updateUser).not.toHaveBeenCalled()
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
  })

  it('rejects a confirmed recovery identity that is not the configured doctor UUID', async () => {
    const { auth, recovery } = fixture('46000000-0000-4000-8000-000000000099')
    await expect(recovery.resume(fragment)).rejects.toThrow()
    await expect(recovery.setPassword('Unique-doctor-password-2026')).rejects.toThrow()
    expect(auth.updateUser).not.toHaveBeenCalled()
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
  })

  it('does not send recovery when the exact doctor UUID is not configured', async () => {
    const { auth, recovery } = fixture('')
    await expect(recovery.request('doctor@example.invalid', 'https://portal.example')).rejects.toThrow()
    expect(auth.resetPasswordForEmail).not.toHaveBeenCalled()
  })

  it('requires a ten-character password and closes a temporary session on route exit', async () => {
    const { auth, recovery } = fixture()
    await recovery.resume(fragment)
    await expect(recovery.setPassword('short')).rejects.toThrow()
    expect(auth.updateUser).not.toHaveBeenCalled()
    await recovery.close()
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
  })
})
