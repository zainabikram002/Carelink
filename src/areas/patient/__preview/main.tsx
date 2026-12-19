import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Navigate, Route, Routes } from 'react-router-dom'
import { PatientWorkspace } from '../PatientWorkspace'
import { LaboratoryPortal } from '../../lab/LaboratoryPortal'
import '../../../base.css'

const queryClient = new QueryClient()
const initialPath = new URLSearchParams(window.location.search).get('screen') === 'lab' ? '/lab' : '/app/patient'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialPath]}>
        <Routes>
          <Route path="/app/patient/*" element={<PatientWorkspace />} />
          <Route path="/lab/*" element={<LaboratoryPortal />} />
          <Route path="*" element={<Navigate to={initialPath} replace />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  </StrictMode>,
)
