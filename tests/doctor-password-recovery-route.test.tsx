// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { StrictMode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { DoctorPasswordRecoveryPage } from '../src/areas/doctor/DoctorPasswordRecovery'

const { recovery } = vi.hoisted(() => ({ recovery: {
  request: vi.fn(async () => undefined),
  resume: vi.fn(async () => undefined),
  setPassword: vi.fn(async () => undefined),
  close: vi.fn(async () => undefined),
} }))
vi.mock('../src/data', () => ({ createDoctorPasswordRecovery: () => recovery }))

afterEach(() => {
  vi.clearAllMocks()
  window.history.replaceState(null, '', '/')
})

describe('doctor recovery route', () => {
  it('returns the same recovery status after a native email request', async () => {
    render(<MemoryRouter><DoctorPasswordRecoveryPage /></MemoryRouter>)
    fireEvent.change(screen.getByLabelText('Existing account email'), { target: { value: 'doctor@example.invalid' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send recovery link' }))
    expect((await screen.findByRole('status')).textContent).toContain('If recovery is available, a link will be sent to the account email.')
    expect(recovery.request).toHaveBeenCalledWith('doctor@example.invalid', window.location.origin)
  })

  it('removes the recovery fragment before accepting a new password', async () => {
    window.history.replaceState(null, '', '/recover/doctor#access_token=opaque&refresh_token=opaque&type=recovery')
    render(<StrictMode><MemoryRouter><DoctorPasswordRecoveryPage /></MemoryRouter></StrictMode>)
    expect(await screen.findByLabelText('New password')).toBeTruthy()
    expect(recovery.resume).toHaveBeenCalledTimes(1)
    expect(window.location.hash).toBe('')
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'A-unique-password-2026' } })
    fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: 'A-unique-password-2026' } })
    fireEvent.click(screen.getByRole('button', { name: 'Set password' }))
    await waitFor(() => expect(recovery.setPassword).toHaveBeenCalledWith('A-unique-password-2026'))
    expect(await screen.findByText('Password updated. The temporary recovery session was signed out.')).toBeTruthy()
  })
})
