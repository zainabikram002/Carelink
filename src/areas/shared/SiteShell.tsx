import { StrictMode, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter, Link, Route, Routes } from 'react-router-dom'
import { Plus } from 'lucide-react'
import type { Site } from '../../contract/enums'
import { demo, site } from '../../data'
import copy from '../../i18n/en.json'
import { SessionProvider } from '../../auth/SessionProvider'
import { SignIn, Unavailable } from '../../auth/SignIn'
import '../../base.css'
import '../../auth/auth.css'

export function AuthFrame({ children }: { children: ReactNode }) {
  return (
    <div className="auth-page">
      <header className="auth-header">
        <Link to="/" className="flex items-center gap-2 font-display text-2xl font-extrabold tracking-tight">
          <Plus aria-hidden className="size-[34px] rounded-[10px] bg-navy p-1.5 text-ice" strokeWidth={4} />
          {site === 'admin' ? copy.admin : 'CareLink'}
        </Link>
        {site === 'admin' && (
          <a href="https://carelink-portal.netlify.app/" referrerPolicy="no-referrer"
            className="py-2 text-sm font-semibold text-teal-dark underline underline-offset-4">
            Return to CareLink
          </a>
        )}
        {import.meta.env.DEV && demo && <span className="text-xs font-medium text-slate-600">{copy.demo}</span>}
      </header>
      {children}
    </div>
  )
}

export function mountSite(expected: Site, routes: ReactNode) {
  const root = document.getElementById('root')
  if (!root || expected !== site) throw new Error('Unexpected site configuration')
  const queryClient = new QueryClient()

  createRoot(root).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <SessionProvider>
            <Routes>
              {routes}
              <Route
                path="/signin"
                element={
                  <AuthFrame>
                    <SignIn />
                  </AuthFrame>
                }
              />
              <Route
                path="*"
                element={
                  <AuthFrame>
                    <Unavailable />
                  </AuthFrame>
                }
              />
            </Routes>
          </SessionProvider>
        </BrowserRouter>
      </QueryClientProvider>
    </StrictMode>,
  )
}
