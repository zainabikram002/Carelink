// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'

const { enrollment, factory, allowed } = vi.hoisted(() => {
  const allowed = '39000000-0000-4000-8000-000000000001'
  const enrollment = {
    requestRecovery: vi.fn(async () => undefined), resumeRecovery: vi.fn(async () => undefined),
    setPassword: vi.fn(async () => undefined), signIn: vi.fn(async () => undefined),
    getIdentity: vi.fn(async () => allowed),
    enroll: vi.fn<(...args: unknown[]) => Promise<{ patientId: string; carelinkId: string }>>(async () => ({ patientId: '39000000-0000-4000-8000-000000000002', carelinkId: 'CL-ABCD-2345' })),
    close: vi.fn(async () => undefined),
  }
  return { allowed, enrollment, factory: vi.fn(() => enrollment) }
})
vi.mock('../../src/data', () => ({ createControlledPatientEnrollment: factory }))
vi.mock('../../src/areas/patient/service', () => ({ isPatientMockMode: () => false, patientService: {} }))
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.clearAllMocks() })

it('hands the verified route-scoped Auth session to the real patient form and existing enrollment adapter', async () => {
  vi.stubEnv('VITE_B_CONTROLLED_PATIENT_ENROLLMENT_USER_ID', allowed)
  const { PatientRegistration } = await import('../../src/areas/patient/PatientRegistration')
  render(<MemoryRouter><PatientRegistration /></MemoryRouter>)
  const set = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
  await screen.findByLabelText('Existing account email')
  expect(screen.queryByLabelText(/Full name/)).toBeNull()
  set(/Existing account email/, 'fictional@example.invalid')
  set(/^Password$/, 'unique-fictional-password')
  fireEvent.click(screen.getByRole('button', { name: 'Continue with password' }))
  await screen.findByLabelText(/Full name/)
  expect(factory).toHaveBeenCalledWith(allowed)
  set(/Full name/, 'Fictional Adult')
  set(/Date of birth/, '1990-01-01')
  set(/Gender/, 'Female')
  set(/Identity type/, 'passport')
  set(/Passport number/, 'DEMO001')
  set(/^Phone/, '+923000000071')
  set(/^Address/, 'Fictional address')
  set(/Contact name/, 'Fictional Contact')
  set(/^Relationship/, 'Sibling')
  set(/Contact phone/, '+923000000072')
  for (const checkbox of screen.getAllByRole('checkbox')) fireEvent.click(checkbox)
  fireEvent.click(screen.getByRole('button', { name: 'Create patient account' }))
  await waitFor(() => expect(screen.getByText('Registration complete')).toBeTruthy())
  expect(screen.getByText('CL-ABCD-2345')).toBeTruthy()
  expect(enrollment.enroll).toHaveBeenCalledTimes(1)
  expect(enrollment.enroll).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
    fullName: 'Fictional Adult',
    consents: { terms: true, privacy: true, emergency: true },
    consentVersions: { terms: 'demo-terms-v2', privacy: 'demo-privacy-v3', emergency: 'demo-emergency-v1' },
  }))
  expect(enrollment.enroll.mock.calls[0]?.[1]).not.toHaveProperty('password')
})
