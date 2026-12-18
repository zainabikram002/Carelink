import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter, Link, Route, Routes, useSearchParams } from 'react-router-dom'
import { ChevronRight, Plus, type LucideIcon } from 'lucide-react'
import type { Site, UserRole } from './contract/enums'
import { data } from './data'
import copy from './i18n/en.json'
import './base.css'

// Temporary entry point only. No identity, access grant or patient data.
function Roles({ roles, icons }: { roles: readonly UserRole[]; icons: LucideIcon[] }) {
  const [params] = useSearchParams()
  const requested = params.get('role')
  const selected = roles.find(role => role === requested)
  if (requested !== null && !selected) return <Unavailable />

  return <>
    <nav aria-label={copy.chooseRole} className="grid gap-2">
      {roles.map((role, i) => {
        const Icon = icons[i]
        const active = selected === role
        return <Link key={role} to={`/signin?role=${role}`}
          aria-current={active ? 'page' : undefined}
          className="flex items-center gap-3 rounded-control border border-line px-4 py-3 font-semibold text-navy hover:bg-paper aria-[current]:border-focus aria-[current]:bg-ice">
          {Icon && <Icon size={20} aria-hidden />}
          {copy.roles[role]}
          <ChevronRight className="ml-auto" size={17} aria-hidden />
        </Link>
      })}
    </nav>
    <p role="status" className="mt-5 text-sm text-slate-600">
      {selected && <strong className="block text-navy">{copy.roles[selected]} · {copy.signIn}</strong>}
      {copy.unavailable}
    </p>
  </>
}

function Unavailable() {
  return <div>
    <h2 className="font-display text-xl font-bold">{copy.unknown}</h2>
    <p className="my-3">{copy.wrongSite}</p>
    <Link className="font-semibold text-navy underline" to="/">{copy.back}</Link>
  </div>
}

export function mountPreview(site: Site, roles: readonly UserRole[], icons: LucideIcon[]) {
  const home = <Roles roles={roles} icons={icons} />
  const root = document.getElementById('root')
  if (!root) throw new Error('Missing root')
  createRoot(root).render(
    <StrictMode>
      <QueryClientProvider client={new QueryClient()}>
        <BrowserRouter>
          <header className="border-b border-line bg-white">
            <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-4">
              <Link to="/" className="flex items-center gap-2 font-display text-xl font-extrabold tracking-tight text-navy">
                <Plus aria-hidden className="size-8 rounded-lg bg-navy p-1.5 text-ice" strokeWidth={4} />
                CareLink
              </Link>
              <span className="text-xs font-medium text-slate-600">{copy.demo}</span>
            </div>
          </header>
          <main className="mx-auto max-w-lg px-4 py-12 sm:py-24">
            <section className="rounded-card border border-line bg-white p-6 sm:p-9">
              <div className="mb-3 flex items-center justify-between gap-2 text-xs font-semibold text-slate-600">
                <span>{copy.preview}</span>
                <span className="rounded-control bg-ice px-2 py-1 text-navy">{copy[data.mode]}</span>
              </div>
              <h1 className="mb-6 font-display text-2xl font-extrabold tracking-tight text-navy sm:text-3xl">
                {copy[site]}
              </h1>
              <Routes>
                <Route path="/" element={home} />
                <Route path="/signin" element={home} />
                <Route path="*" element={<Unavailable />} />
              </Routes>
              {data.mode === 'supabase' && !data.configured &&
                <p className="mt-3 text-sm text-slate-600">{copy.setup}</p>}
            </section>
          </main>
        </BrowserRouter>
      </QueryClientProvider>
    </StrictMode>,
  )
}
