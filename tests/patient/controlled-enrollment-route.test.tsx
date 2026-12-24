// @vitest-environment jsdom
import { StrictMode } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { ControlledEnrollmentAccess } from '../../src/areas/patient/ControlledEnrollmentAccess'
import type { ControlledPatientEnrollment } from '../../src/data/supabase/controlled-patient-enrollment'

function fixture() {
  const enrollment = {
    requestRecovery: vi.fn(async () => undefined), resumeRecovery: vi.fn(async () => undefined),
    setPassword: vi.fn(async () => undefined), signIn: vi.fn(async () => undefined),
    close: vi.fn(async () => undefined),
  }
  const view = render(<StrictMode><MemoryRouter><ControlledEnrollmentAccess enrollment={enrollment as unknown as ControlledPatientEnrollment}>
    {() => <p>Authorized registration form</p>}
  </ControlledEnrollmentAccess></MemoryRouter></StrictMode>)
  return { enrollment, view }
}

afterEach(() => { cleanup(); window.history.replaceState(null, '', '/'); vi.clearAllMocks() })

it('consumes recovery callback only once, removes credentials from URL, retains the session until enrollment or exit', async () => {
  window.history.replaceState(null, '', '/signup/patient#type=recovery&access_token=synthetic-access&refresh_token=synthetic-refresh')
  const { enrollment, view } = fixture()
  await waitFor(() => expect(screen.getByLabelText('New password', { exact: true })).toBeTruthy())
  expect(window.location.hash).toBe('')
  expect(enrollment.resumeRecovery).toHaveBeenCalledTimes(1)
  expect(enrollment.close).not.toHaveBeenCalled()
  fireEvent.change(screen.getByLabelText('New password', { exact: true }), { target: { value: 'unique-fictional-password' } })
  fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: 'unique-fictional-password' } })
  fireEvent.click(screen.getByRole('button', { name: 'Set password and continue' }))
  await waitFor(() => expect(screen.getByText('Authorized registration form')).toBeTruthy())
  expect(enrollment.close).not.toHaveBeenCalled()
  view.unmount()
  await waitFor(() => expect(enrollment.close).toHaveBeenCalledTimes(1))
})
it('offers email recovery without any password or role, with generic status', async () => {
  const { enrollment } = fixture()
  await waitFor(() => expect(screen.getByLabelText('Existing account email')).toBeTruthy())
  fireEvent.change(screen.getByLabelText('Existing account email'), { target: { value: 'fictional@example.invalid' } })
  fireEvent.click(screen.getByRole('button', { name: 'Set or recover password by email' }))
  await waitFor(() => expect(enrollment.requestRecovery).toHaveBeenCalled())
  expect(await screen.findByText('If recovery is available, a link will be sent to the account email. Open it in CareLink.')).toBeTruthy()
  expect(screen.queryByText('Authorized registration form')).toBeNull()
})
