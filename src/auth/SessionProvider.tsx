import {
  createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode,
} from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { siteRoles, type UserRole } from '../contract/enums'
import { ApiError } from '../contract/errors'
import type { Session, Workplace } from '../contract/types'
import { api, data, demo, refreshLogin, site, watchLoginRemoval } from '../data'
import copy from '../i18n/en.json'

interface SessionState {
  session: Session | null
  expired: boolean
  signIn(email: string, password: string, role: UserRole): Promise<void>
  signOut(): Promise<void>
  switchRole(role: UserRole, workplace?: Workplace): Promise<void>
}
const SessionContext = createContext<SessionState | null>(null)

export function useSession() {
  const value = useContext(SessionContext)
  if (!value) throw new Error('SessionProvider is missing')
  return value
}

function valid(s: Session | null) {
  return s && s.active.accountStatus === 'active' && Date.parse(s.expiresAt) > Date.now() &&
    s.roles.includes(s.active.role) && siteRoles[site].some(role => role === s.active.role)
}

function IdleWarning({ stay, leave }: { stay: () => void; leave: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return <dialog ref={ref} aria-labelledby="idle-heading" aria-describedby="idle-description" onCancel={e => e.preventDefault()}
    className="m-auto w-[min(92vw,400px)] rounded-card p-6 text-navy backdrop:bg-navy/50">
    <h2 id="idle-heading" className="font-display text-xl font-bold">{copy.auth.warning}</h2>
    <p id="idle-description" className="my-4">{copy.auth.warningBody}</p>
    <div className="flex flex-wrap gap-3">
      <button className="auth-primary flex-1" onClick={stay}>{copy.auth.stay}</button>
      <button className="rounded-control border border-line px-4" onClick={leave}>{copy.auth.logout}</button>
    </div>
  </dialog>
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const queries = useQueryClient()
  const [session, setSession] = useState<Session | null>()
  const [expired, setExpired] = useState(false)
  const [failed, setFailed] = useState(false)
  const [warning, setWarning] = useState(false)
  const generation = useRef(0)
  const refreshing = useRef(false)
  const refreshedAt = useRef(0)

  const replace = useCallback((value: Session | null, timedOut = false) => {
    generation.current++
    refreshedAt.current = 0
    queries.clear()
    setWarning(false)
    setExpired(timedOut)
    setSession(valid(value) ? value : null)
  }, [queries])

  useEffect(() => {
    let active = true
    if (!demo && !data.configured) { setSession(null); return }
    const current = generation.current
    const unsubscribe = watchLoginRemoval?.(() => replace(null))
    api.auth.getSession().then(s => { if (active && current === generation.current) replace(s) })
      .catch(() => { if (active && current === generation.current) setFailed(true) })
    return () => { active = false; unsubscribe?.() }
  }, [replace])

  const signOut = useCallback(async (timedOut = false) => {
    replace(null, timedOut)
    try { await api.auth.signOut() } catch { setFailed(true) }
  }, [replace])

  const stay = useCallback(async () => {
    if (refreshing.current || !session) return
    const current = generation.current
    refreshing.current = true
    try {
      const next = await refreshLogin()
      if (generation.current !== current) return
      if (!next || !valid(next) || next.active.userId !== session.active.userId ||
          next.active.role !== session.active.role || next.active.ctxId !== session.active.ctxId ||
          next.active.ctxType !== session.active.ctxType) {
        await signOut(true)
        return
      }
      refreshedAt.current = Date.now()
      setSession(next)
      setWarning(false)
    } catch {
      if (generation.current === current) await signOut(true)
    } finally {
      refreshing.current = false
    }
  }, [session, signOut])

  useEffect(() => {
    if (!session) return
    const remaining = () => Date.parse(session.expiresAt) - Date.now()
    const check = () => {
      if (remaining() <= 0) void signOut(true)
      else if (remaining() <= 120_000) setWarning(true)
    }
    const activity = () => {
      if (remaining() <= 0) void signOut(true)
      else if (remaining() <= 120_000) setWarning(true)
      else if (demo || Date.now() - refreshedAt.current >= 30_000) void stay()
    }
    const warnTimer = window.setTimeout(check, Math.max(0, remaining() - 120_000))
    const endTimer = window.setTimeout(check, Math.max(0, remaining()))
    const events = ['pointerdown', 'keydown', 'wheel'] as const
    for (const event of events) window.addEventListener(event, activity, { passive: true })
    window.addEventListener('focus', check)
    document.addEventListener('visibilitychange', check)
    return () => {
      window.clearTimeout(warnTimer)
      window.clearTimeout(endTimer)
      for (const event of events) window.removeEventListener(event, activity)
      window.removeEventListener('focus', check)
      document.removeEventListener('visibilitychange', check)
    }
  }, [session, signOut, stay])

  if (failed) return <div role="alert" className="p-6 text-center">
    <p>{copy.auth.error}</p>
    <button className="underline" onClick={() => window.location.reload()}>{copy.auth.retry}</button>
  </div>
  if (session === undefined) return <p className="p-8 text-center" role="status">{copy.auth.pending}</p>

  async function signIn(email: string, password: string, role: UserRole) {
    const next = await api.auth.signIn(email, password, role)
    if (!valid(next) || next.active.role !== role) {
      await signOut()
      throw new ApiError('FORBIDDEN')
    }
    replace(next)
  }

  async function switchRole(role: UserRole, workplace?: Workplace) {
    const current = ++generation.current
    if (workplace && (role !== 'doctor' || session?.active.role !== 'doctor')) throw new ApiError('FORBIDDEN')
    const ctx = workplace ? { ctxType: workplace.type, ctxId: workplace.id } : await api.auth.resolveActiveRole(role)
    await api.auth.switchRoleContext(role, ctx.ctxType, ctx.ctxId)
    const next = await api.auth.getSession()
    if (generation.current !== current) throw new ApiError('FORBIDDEN')
    if (!next || !valid(next) || next.active.role !== role ||
        (workplace && (next.active.userId !== session?.active.userId || next.active.ctxId !== workplace.id || next.active.ctxType !== workplace.type))) {
      await signOut()
      throw new ApiError('FORBIDDEN')
    }
    replace(next)
  }

  return <SessionContext.Provider value={{ session, expired, signIn, switchRole, signOut: () => signOut() }}>
    {children}
    {warning && session && <IdleWarning stay={stay} leave={() => void signOut()} />}
  </SessionContext.Provider>
}
