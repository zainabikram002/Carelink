// Invoke every five minutes from a trusted scheduler. The RPC grants execution
// only to service_role. Forward authorization so the caller cannot gain privileges.
Deno.serve(async request => {
  const auth = request.headers.get('authorization')
  const url = Deno.env.get('SUPABASE_URL')
  const key = Deno.env.get('SUPABASE_ANON_KEY')
  if (request.method !== 'POST' || !auth?.startsWith('Bearer ') || !url || !key) {
    return new Response(null, { status: 403 })
  }
  const result = await fetch(url + '/rest/v1/rpc/a_reap_sessions', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15_000),
    headers: { apikey: key, Authorization: auth, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (!result.ok) return new Response(null, { status: result.status })
  return Response.json({ ended: await result.json() })
})
