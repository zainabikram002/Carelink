import { createClient } from 'npm:@supabase/supabase-js@2'
import { constantTimeEqual } from './auth.ts'
import { processPurgeCandidates } from './purge-lifecycle.ts'

Deno.serve(async request => {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 })
  const url = Deno.env.get('SUPABASE_URL')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  const schedulerSecret = Deno.env.get('B_REPORT_PURGE_SECRET')
  if (!url || !serviceKey || !schedulerSecret) {
    return Response.json({ error: 'Purge service is not configured.' }, { status: 503 })
  }
  const suppliedSecret = request.headers.get('x-b-report-purge-secret') ?? ''
  if (!constantTimeEqual(suppliedSecret, schedulerSecret)) {
    return Response.json({ error: 'Forbidden.' }, { status: 403 })
  }

  const client = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const { error: expireError } = await client.rpc('b_expire_lab_submissions')
  if (expireError) return Response.json({ error: 'Could not expire pending reports.' }, { status: 503 })
  const { data, error } = await client.rpc('b_reports_due_for_purge')
  if (error) return Response.json({ error: 'Could not list purge candidates.' }, { status: 503 })
  const candidates = (data ?? []) as unknown[]
  const outcome = await processPurgeCandidates(candidates, {
    remove: async (bucket, path) => {
      const { error: removeError } = await client.storage.from(bucket).remove([path])
      if (removeError) throw removeError
    },
    mark: async (rpc, id) => {
      const { error: markError } = await client.rpc(rpc, { p_id: id })
      if (markError) throw markError
    },
  })
  return Response.json({ examined: candidates.length, purged: outcome.removed.length, retry: outcome.failures })
})
