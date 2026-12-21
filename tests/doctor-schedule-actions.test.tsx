// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { DoctorSchedule } from '../src/areas/doctor/pages/DoctorPages'
import type { DoctorDay } from '../src/areas/doctor/schedule'

afterEach(() => { cleanup(); vi.restoreAllMocks() })

test('unconfirmed outcome blocks further actions until a successful refresh', async () => {
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  const now = new Date()
  const day: DoctorDay = { contextId: 'city', workplace: 'City General', greeting: 'Doctor',
    now: now.toISOString(), availableSlotsToday: 0, visits: [{
      id: 'visit', patientLabel: 'Appointment · visit', startsAt: now.toISOString(),
      visitType: 'Consultation', status: 'booked', canRecordOutcome: true,
    }] }
  const recordOutcome = vi.fn().mockRejectedValue(new Error('Response interrupted'))
  let resolve!: (result: boolean) => void
  const retry = vi.fn().mockImplementationOnce(() => new Promise<boolean>(r => { resolve = r })).mockResolvedValueOnce(true)
  const openChart = vi.fn()
  render(<DoctorSchedule state={{ kind: 'ready', day }} focusAppointmentId="visit" retry={retry}
    navigate={vi.fn()} openChart={openChart} recordOutcome={recordOutcome} canEditClinic={false} />)
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Mark completed' })))
  expect(screen.getByText(/Could not confirm the change/)).toBeTruthy()
  const outcome = screen.getByRole('button', { name: 'Mark completed' }) as HTMLButtonElement
  const chart = screen.getByRole('button', { name: 'Request chart access' }) as HTMLButtonElement
  expect(outcome.disabled).toBe(true)
  expect(chart.disabled).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: 'Refresh schedule' }))
  expect(outcome.disabled).toBe(true)
  await act(async () => resolve(false))
  expect(outcome.disabled).toBe(true)
  expect(screen.getByText(/Refresh could not be confirmed/)).toBeTruthy()
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Refresh schedule' })))
  expect(screen.queryByRole('button', { name: 'Mark completed' })).toBeNull()
  expect((screen.getByRole('button', { name: 'Details' }) as HTMLButtonElement).disabled).toBe(false)
  expect(recordOutcome).toHaveBeenCalledTimes(1)
  expect(openChart).not.toHaveBeenCalled()
})
