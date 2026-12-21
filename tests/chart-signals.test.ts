import { expect, test, vi } from 'vitest'
import { readChartRevision, watchChartSignals } from '../src/data/supabase/chart-signals'
import type { GetClient } from '../src/data/supabase/client'

test('only Postgres changes to the signal table can invalidate a chart, without forwarding payloads', () => {
  const channel = { on: vi.fn().mockReturnThis(), subscribe: vi.fn() }
  const db = { channel: vi.fn(() => channel), removeChannel: vi.fn().mockResolvedValue('ok') }
  const notify = vi.fn()
  const marker = crypto.randomUUID()
  const stop = watchChartSignals(() => db as unknown as ReturnType<GetClient>)(marker, notify)
  expect(db.channel).toHaveBeenCalledWith(expect.any(String), { config: { postgres_changes_options: { wait: true } } })
  const status = channel.subscribe.mock.calls[0]![0]
  status('SUBSCRIBED')
  expect(channel.on.mock.calls).toHaveLength(3)
  for (const [index, event] of ['INSERT', 'UPDATE'].entries()) {
    const [kind, filter, receive] = channel.on.mock.calls[index]!
    expect(kind).toBe('postgres_changes')
    expect(filter).toEqual({ event, schema: 'public', table: 'a_chart_signal', filter: 'id=eq.' + marker })
    receive({ new: { id: 'unused' } })
  }
  const [kind, , system] = channel.on.mock.calls[2]!
  expect(kind).toBe('system')
  system({ extension: 'postgres_changes', status: 'error' })
  system({ extension: 'postgres_changes', status: 'ok' })
  expect(notify.mock.calls).toEqual([['ready'], ['changed'], ['changed'], ['disconnected']])
  notify.mockClear()
  status('CHANNEL_ERROR')
  status('TIMED_OUT')
  status('CLOSED')
  stop()
  status('SUBSCRIBED')
  channel.on.mock.calls[0]![2]()
  expect(db.removeChannel).toHaveBeenCalledWith(channel)
  expect(notify.mock.calls).toEqual([['disconnected'], ['disconnected'], ['disconnected']])
})

test('the revision probe sends only the grant and rejects missing, malformed or failed checks', async () => {
  const id = crypto.randomUUID()
  const version = { id: crypto.randomUUID(), revision: crypto.randomUUID() }
  const signal = new AbortController().signal
  const abortSignal = vi.fn().mockResolvedValue({ data: version, error: null })
  const rpc = vi.fn(() => ({ abortSignal }))
  const read = readChartRevision(() => ({ rpc }) as unknown as ReturnType<GetClient>)
  expect(await read(id, signal)).toEqual(version)
  expect(rpc).toHaveBeenCalledWith('a_chart_revision', { p_session_id: id })
  expect(abortSignal).toHaveBeenCalledWith(signal)
  for (const result of [{ data: null }, { data: 'invalid' }, { data: version, error: new Error() }]) {
    abortSignal.mockResolvedValueOnce(result)
    await expect(read(id, signal)).rejects.toThrow('Chart access unavailable')
  }
})
