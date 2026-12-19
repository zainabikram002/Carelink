import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom'
import { LaboratoryPortal } from '../../lab/LaboratoryPortal'
import { PatientRegistration } from '../PatientRegistration'
import { PatientWorkspace } from '../PatientWorkspace'

const queryClient = new QueryClient()

export function PatientLabPreview({ initialPath }: { initialPath?: string }) {
  const start = initialPath ?? (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('screen') === 'lab'
    ? '/lab'
    : '/app/patient')

  return <QueryClientProvider client={queryClient}>
    <MemoryRouter initialEntries={[start]}>
      <nav aria-label="Module B preview navigation" className="flex flex-wrap gap-3 border-b border-line bg-white px-4 py-3 text-sm font-semibold">
        <Link className="b-link" to="/signup/patient">Patient registration</Link>
        <Link className="b-link" to="/app/patient">Patient workspace</Link>
        <Link className="b-link" to="/lab">Laboratory workspace</Link>
        <a className="b-link ml-auto" href="/">Exit preview</a>
      </nav>
      <Routes>
        <Route path="/signup/patient" element={<PatientRegistration />} />
        <Route path="/app/patient/*" element={<PatientWorkspace />} />
        <Route path="/lab/*" element={<LaboratoryPortal />} />
        <Route path="*" element={<PreviewNotFound />} />
      </Routes>
    </MemoryRouter>
  </QueryClientProvider>
}

function PreviewNotFound() {
  return <main className="b-registration"><section className="b-card mx-auto max-w-xl" aria-labelledby="preview-not-found-heading">
    <p className="b-demo-tag">Module B preview</p>
    <h1 id="preview-not-found-heading" className="mt-3 font-display text-2xl font-bold text-navy">Preview page not found</h1>
    <p className="mt-2 text-sm text-muted">That address is not part of this preview. Choose one of the available Module B areas.</p>
    <nav aria-label="Available preview pages" className="mt-5 flex flex-wrap gap-3">
      <Link className="b-button b-button-primary" to="/app/patient">Patient workspace</Link>
      <Link className="b-button b-button-secondary" to="/lab">Laboratory workspace</Link>
      <Link className="b-button b-button-secondary" to="/signup/patient">Patient registration</Link>
    </nav>
  </section></main>
}
