import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { adminRoles, portalRoles, type Site, type UserRole } from '../src/contract/enums'
import { createMockAuth } from '../src/data/mock/auth'
import { createFixtures } from '../src/data/mock/fixtures'

const minute = 60_000
function store() {
  const values = new Map<string, string>()
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value) },
    removeItem: (key: string) => { values.delete(key) },
  }
}

describe('Day 1 mock auth', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-19T09:00:00Z')) })
  afterEach(() => { vi.useRealTimers() })

  it.each([
    ...portalRoles.map(role => ['portal', role] as const),
    ...adminRoles.map(role => ['admin', role] as const),
  ])('isolates %s / %s and expires after inactivity', async (site: Site, role: UserRole) => {
    const storage = store()
    const { auth, demo } = createMockAuth(site, storage)
    const { email, password } = demo.credentials(role)
    const s = await auth.signIn(email, password, role)
    expect(s.active.role).toBe(role)
    expect(s.roles).toEqual([role])
    const other = createMockAuth(site === 'admin' ? 'portal' : 'admin', storage)
    expect(await other.auth.getSession()).toBeNull()
    await expect(other.auth.signIn(email, password, role)).rejects.toMatchObject({ code: 'UNAUTHENTICATED' })
    expect(await createMockAuth(site, storage).auth.getSession()).toEqual(s)
    const limit = (role === 'patient' ? 30 : 15) * minute
    vi.advanceTimersByTime(limit - 1)
    expect(demo.touch()?.active.role).toBe(role)
    vi.advanceTimersByTime(limit)
    expect(demo.touch()).toBeNull()
    expect(await auth.getSession()).toBeNull()
  })

  it('blocks the sixth attempt until fifteen minutes after failure five', async () => {
    const storage = store()
    const { auth, demo } = createMockAuth('portal', storage)
    const { email, password } = demo.credentials('patient')
    for (let i = 0; i < 5; i++) {
      vi.advanceTimersByTime(minute)
      await expect(auth.signIn(email, 'wrong', 'patient')).rejects.toMatchObject({ code: 'UNAUTHENTICATED' })
    }
    vi.advanceTimersByTime(15 * minute - 1)
    const restored = createMockAuth('portal', storage).auth
    await expect(restored.signIn(email.toUpperCase(), password, 'patient')).rejects.toMatchObject({ code: 'RATE_LIMITED' })
    vi.advanceTimersByTime(1)
    await expect(restored.signIn(email, password, 'patient')).resolves.toMatchObject({ roles: ['patient'] })
  })

  it.each(['suspended', 'inactive'] as const)('blocks and logs %s accounts', async status => {
    const f = createFixtures()
    const a = f.accounts.find(a => a.userId === f.amina.userId)!
    const { auth, audit } = createMockAuth('portal', undefined, f)
    await auth.signIn(a.email, f.mockPassword, 'patient')
    a.status = status
    expect(await auth.getSession()).toBeNull()
    await expect(auth.signIn(a.email, f.mockPassword, 'patient')).rejects.toMatchObject({ code: 'ACCOUNT_SUSPENDED' })
    expect(audit.at(-1)).toMatchObject({ action: 'auth.login_blocked', userId: f.amina.userId })
  })

  it('allows only same-user assigned roles, clearing the session on sign-out', async () => {
    const f = createFixtures()
    const a = f.accounts.find(a => a.userId === f.amina.userId)!
    f.accounts.push({ ...a, role: 'doctor' }, { ...a, role: 'main_admin' })
    const { auth } = createMockAuth('portal', undefined, f)
    const s = await auth.signIn(a.email, f.mockPassword, 'patient')
    expect(s.roles).toEqual(['patient', 'doctor'])
    await expect(auth.resolveActiveRole('main_admin')).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await auth.switchRoleContext('doctor', null, null)
    expect((await auth.getSession())?.active.role).toBe('doctor')
    await expect(auth.switchRoleContext('lab_staff', 'laboratory', f.labs[0]!.id))
      .rejects.toMatchObject({ code: 'FORBIDDEN' })
    await auth.signOut()
    await expect(auth.resolveActiveRole('doctor')).rejects.toMatchObject({ code: 'UNAUTHENTICATED' })
  })

  it('checks licence and workplace independently before a doctor context change', async () => {
    const f = createFixtures()
    const { auth, demo } = createMockAuth('portal', undefined, f)
    const login = demo.credentials('doctor')
    await auth.signIn(login.email, login.password, 'doctor')
    await expect(auth.switchRoleContext('doctor', 'hospital', f.city.id)).resolves.toMatchObject({ ctxId: f.city.id })
    await expect(auth.switchRoleContext('doctor', 'hospital', f.hospitals[2]!.id)).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(auth.switchRoleContext('doctor', 'clinic', f.clinic.id)).resolves.toMatchObject({ ctxId: f.clinic.id })
    const pending = f.accounts.find(a => a.userId === f.doctors[1]!.userId)!
    await auth.signIn(pending.email, f.mockPassword, 'doctor')
    await expect(auth.switchRoleContext('doctor', 'hospital', f.central.id)).rejects.toMatchObject({ code: 'NOT_VERIFIED' })
  })

  it('rejects forged tenant IDs and invalid persisted sessions', async () => {
    const storage = store()
    const { auth, demo } = createMockAuth('admin', storage)
    const { email, password } = demo.credentials('hospital_admin')
    await auth.signIn(email, password, 'hospital_admin')
    const key = 'carelink.mock.admin'
    const value = storage.getItem(key)!
    expect(value).not.toContain(password)
    storage.setItem(key, JSON.stringify({ ...JSON.parse(value), ctxId: createFixtures().central.id }))
    expect(await auth.getSession()).toBeNull()
    storage.setItem(key, '{')
    expect(await auth.getSession()).toBeNull()
  })

  it('limits OTP guesses and consumes one-time local recovery requests', async () => {
    const { auth, demo } = createMockAuth('portal')
    const { email, password } = demo.credentials('patient')
    for (let i = 0; i < 3; i++) await expect(auth.verifyOtp('demo', '000000')).rejects.toMatchObject({ code: 'VALIDATION_FAILED' })
    await expect(auth.verifyOtp('demo', demo.otp)).rejects.toMatchObject({ code: 'RATE_LIMITED' })
    await auth.requestPasswordReset(email)
    await expect(auth.resetPassword(demo.otp, 'short')).rejects.toMatchObject({ code: 'VALIDATION_FAILED' })
    await auth.resetPassword(demo.otp, 'Fictional-2026')
    await expect(auth.resetPassword(demo.otp, password)).rejects.toMatchObject({ code: 'ACCESS_EXPIRED' })
    await expect(auth.signIn(email, password, 'patient')).rejects.toMatchObject({ code: 'UNAUTHENTICATED' })
    expect((await auth.signIn(email, 'Fictional-2026', 'patient')).active.role).toBe('patient')
  })
})
