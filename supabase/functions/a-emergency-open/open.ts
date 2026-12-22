import { readBoundedJson } from '../a-shared/bounded-json.ts'

// All authorization, identity, declaration, scope and rate checks are transactional
// inside a_open_emergency. Always forward the caller's JWT, never an elevated key.
export function emergencyOpen(url: string, publicKey: string, portal: string, send: typeof fetch = fetch) {
  return async (request: Request) => {
    if (!portal || request.headers.get('origin') !== portal || !url || !publicKey) {
      return new Response(null, { status: 403 })
    }
    const headers = {
      'Access-Control-Allow-Origin': portal,
      'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Cache-Control': 'no-store',
      'Vary': 'Origin',
    }
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
    const auth = request.headers.get('authorization')
    if (request.method !== 'POST' || !auth || !/^Bearer [^\s]+$/i.test(auth)) {
      return new Response(null, { status: 403, headers })
    }
    try {
      const parsed = await readBoundedJson(request, 8192)
      if (!parsed.ok) return Response.json({ code: 'VALIDATION_FAILED' }, { status: parsed.status, headers })
      const payload = parsed.value
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        return Response.json({ code: 'VALIDATION_FAILED' }, { status: 400, headers })
      }
      const response = await send(url + '/rest/v1/rpc/a_open_emergency', {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000),
        headers: { apikey: publicKey, Authorization: auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ payload }),
      })
      const data = await response.json()
      if (response.ok) return Response.json(data, { headers })
      const allowed = ['UNAUTHENTICATED', 'NOT_VERIFIED', 'IDENTITY_MISMATCH',
        'DUPLICATE_ACTIVE_REQUEST', 'VALIDATION_FAILED', 'ACCESS_EXPIRED']
      return Response.json({ code: allowed.includes(data.message) ? data.message : 'FORBIDDEN' }, { headers })
    } catch {
      return Response.json({ code: 'VALIDATION_FAILED' }, { headers })
    }
  }
}
