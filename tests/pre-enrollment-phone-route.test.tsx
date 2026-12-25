// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, expect, test, vi } from 'vitest'

const { phoneAuth } = vi.hoisted(() => ({ phoneAuth: {
  signIn: vi.fn(async () => ({ phoneConfirmed: false })),
  requestPhoneChange: vi.fn(async () => 'code_sent' as const),
  verifyPhoneChange: vi.fn(async () => true),
  signOut: vi.fn<() => Promise<void>>(() => Promise.resolve()),
} }))
vi.mock('../src/data', () => ({ preEnrollmentPhoneAuth: phoneAuth }))
import { PreEnrollmentPhoneVerification } from '../src/auth/PreEnrollmentPhoneVerification'

afterEach(() => { cleanup(); vi.clearAllMocks() })

test('waits for isolated-session cleanup before returning to Portal sign in', async () => {
  let completeCleanup!: () => void
  phoneAuth.signOut.mockImplementation(() => new Promise<void>(resolve => { completeCleanup = resolve }))
  render(<MemoryRouter initialEntries={['/verify-phone']}><Routes>
    <Route path="/verify-phone" element={<PreEnrollmentPhoneVerification />} />
    <Route path="/signin" element={<p>Portal sign in</p>} />
  </Routes></MemoryRouter>)

  fireEvent.click(screen.getByRole('link', { name: 'Return to Portal sign in' }))
  expect(screen.queryByText('Portal sign in')).toBeNull()
  await act(async () => { completeCleanup() })
  await waitFor(() => expect(screen.getByText('Portal sign in')).toBeTruthy())
  expect(phoneAuth.signOut).toHaveBeenCalled()
})

test('cleans the temporary session when the route unmounts', async () => {
  const view = render(<MemoryRouter initialEntries={['/verify-phone']}><Routes>
    <Route path="/verify-phone" element={<PreEnrollmentPhoneVerification />} />
    <Route path="/signin" element={<p>Portal sign in</p>} />
  </Routes></MemoryRouter>)
  view.unmount()
  await waitFor(() => expect(phoneAuth.signOut).toHaveBeenCalled())
})
