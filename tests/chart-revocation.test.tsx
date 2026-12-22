// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, expect, test, vi } from 'vitest'
import { AppointmentChart, type AppointmentReportService } from '../src/areas/doctor/AppointmentChart'
import type { AppointmentWithTime } from '../src/areas/booking/backend/rpc'

const mocks = vi.hoisted(() => ({
  watch: vi.fn(), revision: vi.fn(), getSession: vi.fn(), requestAccess: vi.fn(), endAccessSession: vi.fn(), rpc: vi.fn(),
}))
vi.mock('../src/data', () => ({
  api: { auth: { getSession: mocks.getSession }, access: mocks },
  clinicalRpc: mocks.rpc, watchChartSignals: mocks.watch, readChartRevision: mocks.revision,
  doctorReportTransport: undefined, aiPresentationOrder: undefined,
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

type Signal = 'ready' | 'changed' | 'disconnected'
async function open(ttl = 60000, connected = true, options?: { lab: boolean; reportService?: AppointmentReportService }) {
  let send!: (signal: Signal) => void
  const stop = vi.fn()
  mocks.watch.mockImplementation((marker: string, listener: typeof send) => {
    expect(marker).toBe('marker')
    send = listener
    if (connected) listener('ready')
    return stop
  })
  vi.useFakeTimers()
  const expiresAt = new Date(Date.now() + ttl).toISOString()
  const route = { id: 'grant', patientId: visit.patientId, workplaceId: ctx.id, active: true,
    expiresAt, label: 'Fictional patient', maskedRef: 'CL-**', visit: 'Consultation' }
  const snapshot = { data: { route, records: [options?.lab ? { ...record, kind: 'lab', source: 'lab_submitted' } : record] } }
  mocks.getSession.mockResolvedValue({ active: actor, expiresAt })
  mocks.revision.mockResolvedValue({ id: 'marker', revision: 'first' })
  mocks.requestAccess.mockResolvedValue({ ...route, ctx, type: 'appointment', scope: 'shared', doctorUserId: 'doctor' })
  mocks.endAccessSession.mockResolvedValue(undefined)
  mocks.rpc.mockImplementation(async name => name === 'c_get_record_detail' ? detail : snapshot)
  const client = new QueryClient()
  const back = vi.fn()
  render(<QueryClientProvider client={client}>
    <AppointmentChart visit={visit} userId="doctor" ctx={ctx} back={back} reportService={options?.reportService} />
  </QueryClientProvider>)
  fireEvent.click(screen.getByText('Request appointment access'))
  await tick(10)
  if (connected) expect(screen.getByText(record.title)).toBeTruthy()
  return { snapshot, route, client, stop, back, signal: (event: Signal) => act(() => send(event)) }
}

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.resetAllMocks()
  vi.unstubAllGlobals()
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

test('no initial chart read without a confirmed subscription, and timeout stays locked', async () => {
  const { signal } = await open(60000, false)
  expect(mocks.rpc).not.toHaveBeenCalled()
  await tick(20000)
  signal('ready')
  await tick()
  expect(screen.getByText(/Access unavailable/)).toBeTruthy()
  expect(mocks.rpc).not.toHaveBeenCalled()
})

test('invalidation conceals the expanded record before a replacement read resolves', async () => {
  const { signal, route } = await open()
  fireEvent.click(screen.getByText('View record'))
  await tick()
  expect(screen.getByText('Fictional finding')).toBeTruthy()
  let finish!: (result: unknown) => void
  mocks.rpc.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  signal('changed')
  expect(screen.queryByText('Fictional finding')).toBeNull()
  expect(screen.queryByText(record.title)).toBeNull()
  await tick()
  finish({ data: { route, records: [] } })
  await tick()
  expect(screen.getByText(/Shared records and reports \(0\)/)).toBeTruthy()
})

test('disconnect discards a late poll and reconnect requires a fresh authorized read', async () => {
  const { signal, snapshot, stop } = await open()
  let finish!: (result: unknown) => void
  mocks.rpc.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  await tick(5000)
  signal('disconnected')
  expect(screen.queryByText(record.title)).toBeNull()
  finish(snapshot)
  await tick(6000)
  expect(screen.queryByText(record.title)).toBeNull()
  expect(mocks.rpc).toHaveBeenCalledTimes(2)
  mocks.rpc.mockResolvedValue({ error: { message: 'FORBIDDEN' } })
  signal('ready')
  await tick()
  expect(screen.getByText(/Access unavailable/)).toBeTruthy()
  cleanup()
  expect(stop).toHaveBeenCalledTimes(1)
  signal('changed')
  await tick()
  expect(mocks.rpc).toHaveBeenCalledTimes(3)
})

test('a signal supersedes an in-flight poll even if its response arrives last', async () => {
  const { snapshot, signal, route } = await open()
  let late!: (result: unknown) => void
  mocks.rpc.mockReturnValueOnce(new Promise(resolve => { late = resolve }))
  await tick(5000)
  mocks.rpc.mockResolvedValue({ data: { route, records: [] } })
  signal('changed')
  await tick()
  late(snapshot)
  await tick()
  expect(screen.queryByText(record.title)).toBeNull()
  expect(screen.getByText(/Shared records and reports \(0\)/)).toBeTruthy()
})

test('reconnect restores only the newly approved chart', async () => {
  const { signal, route } = await open()
  signal('disconnected')
  expect(screen.queryByText(record.title)).toBeNull()
  mocks.rpc.mockResolvedValue({ data: { route, records: [] } })
  signal('ready')
  await tick()
  expect(screen.getByText(/Shared records and reports \(0\)/)).toBeTruthy()
})

test('a missed event still removes a record and its open preview before one second', async () => {
  const { route } = await open()
  fireEvent.click(screen.getByText('View record'))
  await tick()
  expect(screen.getByText('Fictional finding')).toBeTruthy()
  mocks.revision.mockResolvedValue({ id: 'marker', revision: 'private' })
  mocks.rpc.mockResolvedValue({ data: { route, records: [] } })
  await tick(450)
  expect(screen.queryByText(record.title)).toBeNull()
  expect(screen.queryByText('Fictional finding')).toBeNull()
  expect(screen.getByText(/Shared records and reports \(0\)/)).toBeTruthy()
})

test('a stalled revision check hides the chart before one second and ignores late renewal', async () => {
  const { stop } = await open()
  let finish!: (value: unknown) => void
  mocks.revision.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  await tick(910)
  expect(screen.queryByText(record.title)).toBeNull()
  expect(screen.getByText(/Access unavailable/)).toBeTruthy()
  expect(stop).toHaveBeenCalledTimes(1)
  expect(mocks.revision.mock.lastCall?.[1].aborted).toBe(true)
  finish({ id: 'marker', revision: 'first' })
  await tick()
  expect(screen.queryByText(record.title)).toBeNull()
})

test('a denied revision locks the chart without fetching another clinical snapshot', async () => {
  await open()
  mocks.revision.mockRejectedValueOnce(new Error('Access ended'))
  await tick(450)
  expect(screen.queryByText(record.title)).toBeNull()
  expect(mocks.rpc).toHaveBeenCalledTimes(1)
  expect(screen.getByText(/Access unavailable/)).toBeTruthy()
})

test('a revision change during a read discards the returned snapshot before display', async () => {
  const { signal, snapshot } = await open()
  mocks.revision.mockResolvedValueOnce({ id: 'marker', revision: 'first' })
    .mockResolvedValue({ id: 'marker', revision: 'second' })
  mocks.rpc.mockResolvedValueOnce(snapshot).mockReturnValueOnce(new Promise(() => {}))
  signal('changed')
  await tick()
  expect(screen.queryByText(record.title)).toBeNull()
  expect(mocks.rpc).toHaveBeenCalledTimes(3)
})

test('page hide cancels the pending probe and stops background requests', async () => {
  await open()
  const signal = mocks.revision.mock.lastCall?.[1]
  fireEvent(window, new Event('pagehide'))
  expect(signal.aborted).toBe(true)
  mocks.revision.mockClear()
  await tick(2000)
  expect(mocks.revision).not.toHaveBeenCalled()
  expect(screen.queryByText(record.title)).toBeNull()
})

test('ending access conceals the expanded chart immediately and never restores it on a failed close', async () => {
  const { signal, back } = await open()
  fireEvent.click(screen.getByText('View record'))
  await tick()
  expect(screen.getByText('Fictional finding')).toBeTruthy()
  let reject!: (error: Error) => void
  mocks.endAccessSession.mockReturnValueOnce(new Promise((_resolve, fail) => { reject = fail }))
  fireEvent.click(screen.getByRole('button', { name: 'End access' }))
  expect(screen.queryByText(record.title)).toBeNull()
  expect(screen.queryByText('Fictional finding')).toBeNull()
  expect(screen.getByText('Confirming session closure…')).toBeTruthy()
  signal('changed')
  await tick(5000)
  reject(new Error('Network unavailable'))
  await tick()
  expect(screen.getByText(/Session closure could not be confirmed/)).toBeTruthy()
  expect(back).not.toHaveBeenCalled()
  expect(screen.queryByText(record.title)).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Retry ending access' }))
  await tick()
  expect(back).toHaveBeenCalledTimes(1)
  expect(screen.getByText('Session ended.')).toBeTruthy()
  expect(mocks.endAccessSession.mock.calls).toEqual([['grant'], ['grant']])
})

test('switch access from a denied chart shares the same closure confirmation flow', async () => {
  const { back } = await open()
  mocks.revision.mockRejectedValueOnce(new Error('Access denied'))
  await tick(450)
  mocks.endAccessSession.mockRejectedValueOnce(new Error('Cannot confirm closure'))
  fireEvent.click(screen.getByRole('button', { name: 'Switch access' }))
  await tick()
  expect(screen.getByText(/Session closure could not be confirmed/)).toBeTruthy()
  expect(screen.queryByText(record.title)).toBeNull()
  expect(back).not.toHaveBeenCalled()
  expect(mocks.endAccessSession).toHaveBeenCalledWith('grant')
})

test('a close response after leaving the chart never navigates the new workspace', async () => {
  const { back } = await open()
  let finish!: () => void
  mocks.endAccessSession.mockReturnValueOnce(new Promise<void>(resolve => { finish = resolve }))
  fireEvent.click(screen.getByRole('button', { name: 'End access' }))
  cleanup()
  finish()
  await tick()
  expect(back).not.toHaveBeenCalled()
  expect(mocks.endAccessSession).toHaveBeenCalledTimes(1)
})


test('original report service is unavailable by default in the mounted appointment chart', async () => {
  await open(60000, true, { lab: true })
  expect(screen.getByText('Original file preview awaits the protected report service.')).toBeTruthy()
  expect(screen.queryByText('Check available files')).toBeNull()
})

test('an HTTP-only report origin does not prevent the clinical chart or enable downloads', async () => {
  const metadata = vi.fn()
  const sign = vi.fn()
  await open(60000, true, { lab: true, reportService: {
    transport: { listAuthorizedAttachments: metadata, getSignedFileUrl: sign },
    storageOrigin: 'http://127.0.0.1:54321',
  } })
  expect(screen.getByText(record.title)).toBeTruthy()
  expect(screen.getByText('Original file preview awaits the protected report service.')).toBeTruthy()
  expect(screen.queryByText('Check available files')).toBeNull()
  expect(metadata).not.toHaveBeenCalled()
  expect(sign).not.toHaveBeenCalled()
})

test('an invalidation discards a pending scoped report signer response before file fetch', async () => {
  const fetchFile = vi.fn()
  vi.stubGlobal('fetch', fetchFile)
  const metadata = vi.fn(async () => ({ patientId: visit.patientId, sessionId: 'grant', workplaceId: ctx.id, recordId: record.id,
    expiresAt: new Date(Date.now() + 30_000).toISOString(), files: [{ id: 'file', name: 'original.pdf', mime: 'application/pdf', size: 8 }] }))
  let finish!: (value: { url: string; expiresAt: string }) => void
  const sign = vi.fn(() => new Promise<{ url: string; expiresAt: string }>(resolve => { finish = resolve }))
  const { signal, route } = await open(60000, true, { lab: true, reportService: {
    transport: { listAuthorizedAttachments: metadata, getSignedFileUrl: sign }, storageOrigin: 'https://storage.example.test',
  } })
  fireEvent.click(screen.getByText('Check available files'))
  await tick()
  expect(metadata).toHaveBeenCalledWith({ patientId: visit.patientId, sessionId: 'grant', workplaceId: ctx.id, recordId: record.id })
  fireEvent.click(screen.getByText('Preview file'))
  await tick()
  expect(sign).toHaveBeenCalledWith('file', { sessionId: 'grant', workplaceId: ctx.id })
  mocks.rpc.mockResolvedValue({ data: { route, records: [] } })
  signal('changed')
  finish({ url: 'https://storage.example.test/storage/v1/object/sign/medical-files/local/file.pdf?token=fictional', expiresAt: new Date(Date.now() + 20_000).toISOString() })
  await tick()
  expect(fetchFile).not.toHaveBeenCalled()
  expect(screen.queryByText('original.pdf')).toBeNull()
})

test('appointment consultation and report review use the current grant and refresh after a confirmed save', async () => {
  const { snapshot, route } = await open(60000, true, { lab: true })
  const calls: unknown[] = []
  mocks.rpc.mockImplementation(async (name, args) => {
    if (name === 'c_appointment_clinical_action') {
      calls.push(args)
      return { data: { id: 'saved', recordId: 'review' }, error: null }
    }
    return snapshot
  })
  fireEvent.click(screen.getByRole('button', { name: 'Clinical actions' }))
  for (const label of ['Chief complaint', 'Findings', 'Examination', 'Assessment', 'Plan']) {
    fireEvent.change(screen.getByLabelText(label), { target: { value: 'Fictional ' + label } })
  }
  fireEvent.click(screen.getByRole('button', { name: 'Save consultation' }))
  await tick()
  expect(calls).toEqual([expect.objectContaining({ patient_id: route.patientId, session_id: route.id,
    action: 'consultation', payload: expect.objectContaining({ chiefComplaint: 'Fictional Chief complaint' }) })])
  expect(screen.getByText('Saved. Refreshing clinical records…')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: /Shared records and reports/ }))
  fireEvent.click(screen.getByText('Review report'))
  fireEvent.change(screen.getByLabelText('Interpretation and remarks'), { target: { value: 'Fictional review' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save separate review' }))
  await tick()
  expect(calls[1]).toEqual({ patient_id: route.patientId, session_id: route.id, action: 'report_review',
    payload: { recordId: record.id, remarks: 'Fictional review' } })
  expect(screen.getByText('Review saved.')).toBeTruthy()
  expect(mocks.rpc.mock.calls.filter(([name]) => name === 'c_get_patient_chart').length).toBeGreaterThanOrEqual(3)
})

test('a stale clinical write denial conceals the chart and does not retry through another grant', async () => {
  await open(60000, true, { lab: true })
  mocks.rpc.mockResolvedValueOnce({ data: null, error: { message: 'NO_ACTIVE_SESSION' } })
  fireEvent.click(screen.getByText('Review report'))
  fireEvent.change(screen.getByLabelText('Interpretation and remarks'), { target: { value: 'Fictional remarks' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save separate review' }))
  await tick()
  expect(screen.getByText(/Access unavailable/)).toBeTruthy()
  expect(screen.queryByText(record.title)).toBeNull()
  expect(mocks.rpc.mock.calls.filter(([name]) => name === 'c_appointment_clinical_action')).toHaveLength(1)
  expect(mocks.rpc.mock.calls.some(([name]) => name === 'create_report_review')).toBe(false)
})
