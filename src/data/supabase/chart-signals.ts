import type { GetClient } from './client'
import { z } from 'zod'

export type ChartSignal = 'ready' | 'changed' | 'disconnected'

const revision = z.object({ id: z.string().uuid(), revision: z.string().uuid() })

export const readChartRevision = (client: GetClient) => async (sessionId: string, signal: AbortSignal) => {
  const { data, error } = await client().rpc('a_chart_revision', { p_session_id: sessionId }).abortSignal(signal)
  const result = revision.safeParse(data)
  if (error || !result.success) throw new Error('Chart access unavailable')
  return result.data
}

// Postgres Changes authorizes each signal through RLS. Never trust a channel
// name, event payload or subscription status as permission to read a chart.
export const watchChartSignals = (client: GetClient) => (markerId: string, notify: (signal: ChartSignal) => void) => {
  const db = client()
  // Do not disrupt drafts in a second chart open under the same login.
  const filter = 'id=eq.' + markerId
  let active = true
  const channel = db.channel('chart-refresh-' + crypto.randomUUID(), {
    config: { postgres_changes_options: { wait: true } },
  })
  const changed = () => { if (active) notify('changed') }
  channel
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'a_chart_signal', filter }, changed)
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'a_chart_signal', filter }, changed)
    .on('system', {}, message => {
      // The database stream can fail while the WebSocket remains connected.
      if (active && message.extension === 'postgres_changes' && message.status !== 'ok') notify('disconnected')
    })
    .subscribe(status => {
      if (active) notify(status === 'SUBSCRIBED' ? 'ready' : 'disconnected')
    })
  return () => {
    active = false
    void db.removeChannel(channel).catch(() => undefined)
  }
}
