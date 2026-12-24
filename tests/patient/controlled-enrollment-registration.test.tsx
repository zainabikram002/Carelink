// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'

const { enrollment, factory } = vi.hoisted(() => {
  const enrollment = {
    signUp: vi.fn(async () => ({ confirmationRequired: true as const })),
    resumeEmailConfirmation: vi.fn(async () => ({ phoneConfirmed: false })),
    requestPhoneChange: vi.fn(async () => 'code_sent' as const),
    verifyPhoneChange: vi.fn(async () => undefined),
    requestRecovery: vi.fn(async () => undefined), resumeRecovery: vi.fn(async () => undefined),
    setPassword: vi.fn(async () => undefined), signIn: vi.fn(async () => ({ phoneConfirmed: true })),
    getIdentity: vi.fn(async () => '39000000-0000-4000-8000-000000000001'),
    enroll: vi.fn<(...args: unknown[]) => Promise<{ patientId: string; carelinkId: string }>>(async () => ({ patientId: '39000000-0000-4000-8000-000000000002', carelinkId: 'CL-ABCD-2345' })),
    close: vi.fn(async () => undefined),
  }
  return { enrollment, factory: vi.fn(() => enrollment) }
})
vi.mock('../../src/data', () => ({ createControlledPatientEnrollment: factory }))
vi.mock('../../src/areas/patient/service', () => ({ isPatientMockMode: () => false, patientService: {} }))
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.clearAllMocks(); window.history.replaceState(null, '', '/') })

it('requires email confirmation and phone OTP before the existing transactional enrollment path', async () => {
  vi.stubEnv('VITE_PATIENT_SMS_READY', 'true')
  vi.stubEnv('VITE_B_PUBLIC_PATIENT_REGISTRATION_ENABLED', 'true')
  vi.resetModules()
  const { PatientRegistration } = await import('../../src/areas/patient/PatientRegistration')
  const view = render(<MemoryRouter><PatientRegistration /></MemoryRouter>)
  const set = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
  await screen.findByLabelText('Email address')
  set(/^Email address$/, 'fictional@example.invalid')
  set(/^Password$/, 'unique-fictional-password')
  set(/^Confirm password$/, 'unique-fictional-password')
  fireEvent.click(screen.getByRole('button', { name: 'Create account and send confirmation' }))
  await waitFor(() => expect(enrollment.signUp).toHaveBeenCalledWith('fictional@example.invalid', 'unique-fictional-password', window.location.origin))
  expect(screen.queryByLabelText(/Full name/)).toBeNull()
  expect(enrollment.enroll).not.toHaveBeenCalled()

  view.unmount()
  window.history.replaceState(null, '', '/signup/patient#type=signup&access_token=synthetic-access&refresh_token=synthetic-refresh')
  render(<MemoryRouter><PatientRegistration /></MemoryRouter>)
  await screen.findByLabelText('Phone number')
  fireEvent.change(screen.getByLabelText('Phone number'), { target: { value: '+923000000071' } })
  fireEvent.click(screen.getByRole('button', { name: 'Send phone verification code' }))
  await screen.findByLabelText('Six-digit SMS code')
  fireEvent.change(screen.getByLabelText('Six-digit SMS code'), { target: { value: '123456' } })
  fireEvent.click(screen.getByRole('button', { name: 'Verify phone' }))
  await screen.findByLabelText(/Full name/)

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
  expect(factory).toHaveBeenCalledWith()
  expect(enrollment.resumeEmailConfirmation).toHaveBeenCalledOnce()
  expect(enrollment.requestPhoneChange).toHaveBeenCalledWith('+923000000071')
  expect(enrollment.verifyPhoneChange).toHaveBeenCalledWith('+923000000071', '123456')
  expect(enrollment.enroll).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
    fullName: 'Fictional Adult', consents: { terms: true, privacy: true, emergency: true },
    consentVersions: { terms: 'demo-terms-v2', privacy: 'demo-privacy-v3', emergency: 'demo-emergency-v1' },
  }))
  expect(enrollment.enroll.mock.calls[0]?.[1]).not.toHaveProperty('password')
})

it('keeps public registration closed unless the Portal build gate is explicitly enabled', async () => {
  vi.stubEnv('VITE_B_PUBLIC_PATIENT_REGISTRATION_ENABLED', 'false')
  vi.resetModules()
  const { PatientRegistration } = await import('../../src/areas/patient/PatientRegistration')
  render(<MemoryRouter><PatientRegistration /></MemoryRouter>)
  expect(await screen.findByText(/Public registration is currently unavailable/)).toBeTruthy()
  expect(factory).not.toHaveBeenCalled()
  expect(screen.queryByLabelText('Email address')).toBeNull()
})

it('blocks account creation if public signup is selected without SMS readiness', async () => {
  vi.stubEnv('VITE_B_PUBLIC_PATIENT_REGISTRATION_ENABLED', 'true')
  vi.stubEnv('VITE_PATIENT_SMS_READY', 'false')
  vi.resetModules()
  const { PatientRegistration } = await import('../../src/areas/patient/PatientRegistration')
  render(<MemoryRouter><PatientRegistration /></MemoryRouter>)
  expect(factory).not.toHaveBeenCalled()
  expect(screen.queryByLabelText('Email address')).toBeNull()
})
