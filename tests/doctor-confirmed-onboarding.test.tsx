// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { DoctorOnboarding } from '../src/areas/doctor/pages/DoctorOnboarding'
const identity = { userId: '00000000-0000-4000-8000-000000000001', loginId: 'fictional-login',
  email: 'doctor@example.invalid', phone: '+923000000000' }
const props = { hospitals: [], directoryState: 'ready' as const, reloadDirectory: vi.fn(), onSignIn: vi.fn() }
afterEach(cleanup)
test('confirmed continuation sends only professional details and evidence, with no password input', async () => {
  const register = vi.fn().mockResolvedValue({ licenceStatus: 'pending', affiliationStatus: 'not_requested' })
  render(<DoctorOnboarding {...props} mode="supabase" identity={identity} register={register} />)
  const email = screen.getByLabelText('Professional email') as HTMLInputElement
  const phone = screen.getByLabelText('Phone') as HTMLInputElement
  expect(email.readOnly).toBe(true)
  expect(email.value).toBe(identity.email)
  expect(phone.readOnly).toBe(true)
  expect(phone.value).toBe(identity.phone)
  expect(screen.queryByLabelText('Create password')).toBeNull()
  for (const [label, value] of [['Full legal name', 'Sample Doctor'], ['Professional registration number (PMDC)', 'TEST-123'],
    ['Qualification', 'Sample degree'], ['Specialisation', 'General'], ['Years of experience', '5']] as const) {
    fireEvent.change(screen.getByLabelText(label), { target: { value } })
  }
  const photo = new File(['synthetic'], 'sample.png', { type: 'image/png' })
  const pdf = new File(['synthetic'], 'evidence.pdf', { type: 'application/pdf' })
  fireEvent.change(screen.getByLabelText('Upload picture'), { target: { files: [photo] } })
  fireEvent.change(screen.getByLabelText(/Licence evidence/), { target: { files: [pdf] } })
  fireEvent.change(screen.getByLabelText(/Degree evidence/), { target: { files: [pdf] } })
  fireEvent.click(screen.getByRole('checkbox'))
  fireEvent.click(screen.getByRole('button', { name: 'Submit registration' }))
  await waitFor(() => expect(screen.getByText('Registration submitted')).toBeTruthy())
  expect(register).toHaveBeenCalledExactlyOnceWith({
    registrationNumber: 'TEST-123', fullName: 'Sample Doctor', qualification: 'Sample degree', specialty: 'General',
    yearsExperience: '5', workplace: 'independent', hospitalId: '', department: '', verificationConsent: true,
    documents: { photo, licence: pdf, degree: pdf },
  })
})
test('login replacement clears entered details and evidence; invalid identity cannot submit', () => {
  const register = vi.fn()
  const { rerender } = render(<DoctorOnboarding {...props} mode="supabase" identity={identity} register={register} />)
  const name = () => screen.getByLabelText('Full legal name') as HTMLInputElement
  fireEvent.change(name(), { target: { value: 'Fictional name' } })
  const photo = screen.getByLabelText('Upload picture') as HTMLInputElement
  fireEvent.change(photo, { target: { files: [new File(['synthetic'], 'sample.png', { type: 'image/png' })] } })
  rerender(<DoctorOnboarding {...props} mode="supabase" identity={{ ...identity, loginId: 'new-login' }} register={register} />)
  expect(name().value).toBe('')
  expect(screen.getByLabelText('Upload picture')).not.toBe(photo)
  rerender(<DoctorOnboarding {...props} mode="supabase" identity={{ ...identity, phone: '' }} register={register} />)
  expect(screen.queryByRole('button', { name: 'Submit registration' })).toBeNull()
  expect(register).not.toHaveBeenCalled()
})
test('mock signup retains its distinct password and demo flow', () => {
  render(<DoctorOnboarding {...props} mode="mock" register={vi.fn()} />)
  expect(screen.getByLabelText('Create password')).toBeTruthy()
  expect(screen.getByLabelText('Confirm password')).toBeTruthy()
  expect(screen.getByText(/Fictional demo only/)).toBeTruthy()
  expect((screen.getByLabelText('Professional email') as HTMLInputElement).readOnly).toBe(false)
})
