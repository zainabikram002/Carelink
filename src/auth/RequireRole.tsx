import { useState, type ReactNode } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { LogOut, ShieldCheck } from 'lucide-react'
import { siteRoles, type UserRole } from '../contract/enums'
import { roleHome } from '../contract/routes'
import { errorMessages } from '../contract/errors'
import { data, site } from '../data'
import copy from '../i18n/en.json'
import { useSession } from './SessionProvider'

const t = copy.auth

function SwitchAccess() {
  const { session, switchRole, signOut } = useSession()
  const navigate = useNavigate()
  const [error, setError] = useState(false)
  if (!session) return null
  async function change(role: UserRole) {
    try {
      if (session?.roles.includes(role)) {
        await switchRole(role)
        navigate(roleHome[role], { replace: true })
      } else {
        await signOut()
        navigate('/signin?role=' + role, { replace: true })
      }
    } catch { setError(true) }
  }
  return <div className="mt-6">
    <details className="rounded-control border border-line">
      <summary className="cursor-pointer px-4 py-3 font-semibold">{t.switch}</summary>
      {siteRoles[site].map(role =>
        <button key={role} className="flex w-full justify-between gap-2 border-t border-line px-4 py-3 text-sm enabled:hover:bg-paper disabled:bg-ice"
          disabled={session.active.role === role} onClick={() => void change(role)}>
          <span>{copy.roles[role]}</span>
          <span>{session.active.role === role ? t.current : session.roles.includes(role) ? t.open : copy.signIn}</span>
        </button>)}
    </details>
    {error && <p role="alert">{t.error}</p>}
    <button className="mt-5 flex items-center gap-2 text-sm font-semibold" onClick={() => void signOut()}>
      <LogOut size={16} aria-hidden /> {t.logout}
    </button>
  </div>
}

export function RequireRole({ roles, children }: { roles: readonly UserRole[]; children: ReactNode }) {
  const { session } = useSession()
  if (!session) return <Navigate to={'/signin?role=' + roles[0]} replace />
  if (session.active.accountStatus !== 'active' || !roles.includes(session.active.role) ||
      !siteRoles[site].some(role => role === session.active.role)) {
    return <section className="auth-message">
      <h1>403 · {t.noPermission}</h1>
      <p>{errorMessages.FORBIDDEN}</p>
      <Link className="mt-3 block underline" to={roleHome[session.active.role]}>{copy.back}</Link>
      <SwitchAccess />
    </section>
  }
  return children
}

// Temporary protected destination. Each area owner will supply their real dashboard.
export function SignedIn() {
  const { session } = useSession()
  if (!session) return null
  return <section className="auth-message">
    <p className="mb-4 flex items-center gap-2 text-sm font-semibold">
      <ShieldCheck aria-hidden className="text-teal" /> {copy[data.mode]} · {t.signedIn}
    </p>
    <h1>{copy.roles[session.active.role]}</h1>
    <p>{t.dashboardPending}</p>
    <SwitchAccess />
  </section>
}
