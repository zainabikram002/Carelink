// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, expect, test, vi } from 'vitest'
import { AppointmentChart } from '../src/areas/doctor/AppointmentChart'
import type { AppointmentWithTime } from '../src/areas/booking/backend/rpc'

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(), requestAccess: vi.fn(), endAccessSession: vi.fn(), rpc: vi.fn(),
}))
vi.mock('../src/data', () => ({
  api: { auth: { getSession: mocks.getSession }, access: mocks },
  clinicalRpc: mocks.rpc,
}))

const ctx = { id: 'hospital', type: 'hospital' } as const
const actor = { role: 'doctor', userId: 'doctor', ctxId: ctx.id, ctxType: ctx.type, accountStatus: 'active' }
const visit = { id: 'visit', patientId: 'patient', visitType: 'consultation' } as AppointmentWithTime
const record = {
  id: 'record', patientId: visit.patientId, sessionId: 'grant', visibility: 'shared', status: 'active',
  title: 'Fictional consultation', kind: 'consultation', date: '2026-12-01', source: 'hospital_verified',
}
const detail = { data: { record, facts: [{ section: 'notes', text: 'Fictional finding' }] } }
const tick = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })

async function open(ttl = 60000) {
  vi.useFakeTimers()
  const expiresAt = new Date(Date.now() + ttl).toISOString()
  const route = { id: 'grant', patientId: visit.patientId, workplaceId: ctx.id, active: true,
    expiresAt, label: 'Fictional patient', maskedRef: 'CL-**', visit: 'Consultation' }
  const snapshot = { data: { route, records: [record] } }
  mocks.getSession.mockResolvedValue({ active: actor, expiresAt })
  mocks.requestAccess.mockResolvedValue({ ...route, ctx, type: 'appointment', scope: 'shared', doctorUserId: 'doctor' })
  mocks.endAccessSession.mockResolvedValue(undefined)
  mocks.rpc.mockImplementation(async name => name === 'c_get_record_detail' ? detail : snapshot)
  const client = new QueryClient()
  render(<QueryClientProvider client={client}>
    <AppointmentChart visit={visit} userId="doctor" ctx={ctx} back={vi.fn()} />
  </QueryClientProvider>)
  fireEvent.click(screen.getByText('Request appointment access'))
  await tick(10)
  expect(screen.getByText(record.title)).toBeTruthy()
  return { snapshot, route, client }
}

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.resetAllMocks()
})

test('newly private record disappears with its expanded preview and leaves no reusable chart entry', async () => {
  const { route, client } = await open()
  fireEvent.click(screen.getByText('View record'))
  await tick()
  expect(screen.getByText('Fictional finding')).toBeTruthy()
  mocks.rpc.mockResolvedValue({ data: { route, records: [] } })
  await tick(5000)
  expect(screen.queryByText(record.title)).toBeNull()
  expect(screen.queryByText('Fictional finding')).toBeNull()
  expect(screen.getByText(/Shared records and reports \(0\)/)).toBeTruthy()
  expect(client.getQueryCache().getAll()).toHaveLength(0)
})

test.each([{ accountStatus: 'suspended' }, { ctxId: 'other' }, { userId: 'other' }, { role: 'patient' }])(
  'locks an open chart on a changed actor %o', async change => {
    await open()
    mocks.getSession.mockResolvedValue({ active: { ...actor, ...change }, expiresAt: new Date(Date.now() + 60000).toISOString() })
    await tick(5000)
    expect(screen.getByText(/Access unavailable/)).toBeTruthy()
    expect(screen.queryByText(record.title)).toBeNull()
  })

test('denied detail closes the chart before the next poll', async () => {
  await open()
  mocks.rpc.mockResolvedValueOnce({ error: { message: 'FORBIDDEN' } })
  fireEvent.click(screen.getByText('View record'))
  await tick()
  expect(screen.getByText(/Access unavailable/)).toBeTruthy()
  expect(screen.queryByText(record.title)).toBeNull()
})

test('expiry locks even between polls', async () => {
  await open(2000)
  await tick(2000)
  expect(screen.getByText(/Access unavailable/)).toBeTruthy()
  expect(screen.queryByText(record.title)).toBeNull()
})

test('a stalled check locks the chart and late success cannot restore it', async () => {
  const { snapshot } = await open()
  let finish!: (value: unknown) => void
  mocks.rpc.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  await tick(10000)
  expect(screen.getByText(/Access unavailable/)).toBeTruthy()
  finish(snapshot)
  await tick()
  expect(screen.queryByText(record.title)).toBeNull()
})

test('page return requires fresh authorization and ignores old in-flight details', async () => {
  const { route } = await open()
  let finish!: (value: unknown) => void
  mocks.rpc.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  fireEvent.click(screen.getByText('View record'))
  await tick()
  fireEvent(window, new Event('pagehide'))
  expect(screen.queryByText(record.title)).toBeNull()
  mocks.rpc.mockResolvedValue({ data: { route, records: [] } })
  fireEvent(window, new Event('pageshow'))
  await tick()
  finish(detail)
  await tick()
  expect(screen.getByText(/Shared records and reports \(0\)/)).toBeTruthy()
  expect(screen.queryByText('Fictional finding')).toBeNull()
})
