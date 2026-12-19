import { z } from 'zod'
import { siteRoles, type ContextType, type Site, type UserRole } from '../../contract/enums'
import { ApiError } from '../../contract/errors'
import type { RoleContext, Session } from '../../contract/types'
import type { ModuleA } from '../../contract/api'
import { newPassword, signInSchema, userRole, utcTimestamp, uuid } from '../../contract/schemas'
import { createFixtures } from './fixtures'
import { pendingA } from '../pending'

const minute = 60_000
const stored = z.object({
  userId: uuid, role: userRole, ctxType: z.enum(['hospital', 'clinic', 'laboratory']).nullable(),
  ctxId: uuid.nullable(), expiresAt: utcTimestamp,
})
type Stored = z.infer<typeof stored>
type Fixtures = ReturnType<typeof createFixtures>
type Account = Fixtures['accounts'][number]
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

function deny(code: ApiError['code'] = 'FORBIDDEN'): never {
  throw new ApiError(code)
}

function deadline(role: UserRole) {
  // The PRD leaves laboratory idle time open. Use the shorter staff interval.
  return new Date(Date.now() + (role === 'patient' ? 30 : 15) * minute).toISOString()
}

function contextFor(f: Fixtures, account: Account, type: ContextType | null, id: string | null): RoleContext {
  const { userId, role, status: accountStatus } = account
  if (accountStatus !== 'active') deny('ACCOUNT_SUSPENDED')
  const base = { userId, accountStatus }
  if (role === 'hospital_admin' || role === 'lab_staff') {
    const orgId = account.ctxId
    if (!orgId || id !== orgId) deny()
    if (role === 'hospital_admin' && type === 'hospital' &&
      f.hospitals.some(h => h.id === id && h.status === 'approved')) {
      return { ...base, role, ctxType: type, ctxId: id }
    }
    if (role === 'lab_staff' && type === 'laboratory' &&
      f.labs.some(l => l.id === id && l.status === 'approved')) {
      return { ...base, role, ctxType: type, ctxId: id }
    }
    deny()
  }
  if (type === null && id === null) return { ...base, role, ctxType: null, ctxId: null }
  if (role !== 'doctor' || !id) deny()
  const doctor = f.doctors.find(d => d.userId === userId)
  if (doctor?.licence !== 'approved') deny('NOT_VERIFIED')
  if (type === 'hospital' && f.hospitals.some(h => h.id === id && h.status === 'approved') &&
    f.affiliations.some(a => a.doctorId === doctor.id && a.hospitalId === id && a.status === 'approved')) {
    return { ...base, role, ctxType: type, ctxId: id }
  }
  if (type === 'clinic' && f.clinic.id === id && f.clinic.doctorId === doctor.id && f.clinic.status === 'approved') {
    return { ...base, role, ctxType: type, ctxId: id }
  }
  return deny()
}

function defaultContext(f: Fixtures, account: Account) {
  const type = account.role === 'hospital_admin' ? 'hospital' : account.role === 'lab_staff' ? 'laboratory' : null
  return contextFor(f, account, type, account.ctxId)
}

// Development only. Persist a tab-scoped fictional session, never credentials or a live token.
export function createMockAuth(site: Site, storage?: Store, f = createFixtures()) {
  const key = `carelink.mock.${site}`
  const allowed = (role: UserRole) => siteRoles[site].some(r => r === role)
  const accounts = f.accounts.filter(a => allowed(a.role))
  const audit: { action: string; userId: string; at: string }[] = []
  const failures = new Map<string, number[]>()
  const otpAttempts = new Map<string, number[]>()
  const passwords = new Map<string, string>()
  let recovery: { userId?: string; expires: number } | undefined
  let memory: Stored | null = null

  function log(action: string, userId: string) {
    audit.push({ action, userId, at: new Date().toISOString() })
  }

  function clear() {
    memory = null
    storage?.removeItem(key)
  }

  function snapshot(active: RoleContext, expiresAt: string): Session {
    const roles = accounts.filter(a => a.userId === active.userId && a.status === 'active').map(a => a.role)
    return { active, roles: [...new Set(roles)], expiresAt }
  }

  function save(active: RoleContext) {
    const expiresAt = deadline(active.role)
    const { userId, role, ctxType, ctxId } = active
    memory = { userId, role, ctxType, ctxId, expiresAt }
    storage?.setItem(key, JSON.stringify(memory))
    return snapshot(active, expiresAt)
  }

  function current(): Session | null {
    try {
      const raw = storage ? storage.getItem(key) : null
      const value = storage ? (raw && JSON.parse(raw)) : memory
      if (!value) return null
      const s = stored.parse(value)
      const a = accounts.find(a => a.userId === s.userId && a.role === s.role && a.ctxId ===
        (s.role === 'doctor' ? null : s.ctxId))
      if (!a || Date.parse(s.expiresAt) <= Date.now() || s.expiresAt > deadline(s.role)) {
        clear()
        return null
      }
      return snapshot(contextFor(f, a, s.ctxType, s.ctxId), s.expiresAt)
    } catch {
      clear()
      return null
    }
  }

  function assigned(role: UserRole, ctxId?: string | null) {
    const session = current()
    if (!session) deny('UNAUTHENTICATED')
    const account = accounts.find(a => a.userId === session.active.userId && a.role === role &&
      (role === 'doctor' || ctxId === undefined || a.ctxId === ctxId))
    if (!account) deny()
    return account
  }

  function verify(subject: string, code: string) {
    const attempts = (otpAttempts.get(subject) ?? []).filter(t => t > Date.now() - 10 * minute)
    if (attempts.length >= 3) deny('RATE_LIMITED')
    otpAttempts.set(subject, [...attempts, Date.now()])
    if (!subject.trim() || code !== f.mockOtp) deny('VALIDATION_FAILED')
  }

  const auth: ModuleA['auth'] = {
    ...pendingA.auth,
    async signIn(email, password, role) {
      const normalized = email.trim().toLowerCase()
      const account = accounts.find(a => a.email === normalized && a.role === role)
      // Preserve known account lockouts across reloads without persisting typed email addresses.
      const owner = accounts.find(a => a.email === normalized)
      const failureKey = owner && `${key}.failures.${owner.userId}`
      const saved = failureKey && storage?.getItem(failureKey)
      const prior = saved ? saved.split(',').map(Number).filter(Number.isFinite) : failures.get(normalized) ?? []
      const last = prior.at(-1)
      if (prior.length >= 5 && last !== undefined && Date.now() < last + 15 * minute) deny('RATE_LIMITED')
      if (!account || !signInSchema(site).safeParse({ email: normalized, password, role }).success ||
          password !== (passwords.get(account.userId) ?? f.mockPassword)) {
        const recent = prior.filter(t => t > Date.now() - 15 * minute)
        recent.push(Date.now())
        failures.set(normalized, recent)
        if (failureKey) storage?.setItem(failureKey, recent.join(','))
        deny('UNAUTHENTICATED')
      }
      if (account.status !== 'active') {
        log('auth.login_blocked', account.userId)
        deny('ACCOUNT_SUSPENDED')
      }
      const session = save(defaultContext(f, account))
      failures.delete(normalized)
      if (failureKey) storage?.removeItem(failureKey)
      log('auth.login', account.userId)
      return session
    },
    async getSession() { return current() },
    async signOut() {
      const session = current()
      clear()
      if (session) log('auth.logout', session.active.userId)
    },
    async resolveActiveRole(role) {
      return defaultContext(f, assigned(role))
    },
    async switchRoleContext(role, type, id) {
      const active = contextFor(f, assigned(role, id), type, id)
      save(active)
      log('auth.role_switched', active.userId)
      return active
    },
    async verifyOtp(phone, code) { verify(phone, code) },
    async requestPasswordReset(email) {
      const account = accounts.find(a => a.email === email.trim().toLowerCase() && a.status === 'active')
      recovery = { userId: account?.userId, expires: Date.now() + 10 * minute }
    },
    async resetPassword(token, password) {
      if (!recovery || recovery.expires <= Date.now()) deny('ACCESS_EXPIRED')
      verify(recovery.userId ?? 'unknown', token)
      if (!recovery.userId || !newPassword.safeParse(password).success) deny('VALIDATION_FAILED')
      passwords.set(recovery.userId, password)
      recovery = undefined
      clear()
    },
  }

  return {
    auth, audit,
    demo: {
      otp: f.mockOtp,
      credentials(role: UserRole) {
        const a = accounts.find(a => a.role === role && a.status === 'active')
        if (!a) deny()
        return { email: a.email, password: f.mockPassword }
      },
      touch() {
        const s = current()
        return s ? save(s.active) : null
      },
    },
  }
}
