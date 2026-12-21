import { createClient } from 'npm:@supabase/supabase-js@2'
import { corsHeadersFor, corsJson, corsText, parseAllowedOrigins, preflightResponse } from '../b-shared/cors.ts'

Deno.serve(async request => {
  const allowedOrigins = parseAllowedOrigins(Deno.env.get('B_ALLOWED_ORIGINS') ?? '')
  const preflight = preflightResponse(request, allowedOrigins)
  if (preflight) return preflight
  if (!corsHeadersFor(request.headers.get('origin'), allowedOrigins)) {
    return corsJson(request, allowedOrigins, { error: 'Origin is not allowed.' }, 403)
  }
  const respond = (body: unknown, status = 200) => corsJson(request, allowedOrigins, body, status)
  if (request.method !== 'POST') return corsText(request, allowedOrigins, 'Method not allowed', 405)
  const authorization = request.headers.get('authorization')
  const accessToken = authorization?.match(/^Bearer\s+(.+)$/i)?.[1]
  const url = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!accessToken || !url || !anonKey || !serviceKey) {
    return respond({ error: 'Authentication is missing.' }, 401)
  }
  const userClient = createClient(url, anonKey, {
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: authData, error: authError } = await userClient.auth.getUser(accessToken)
  if (authError || !authData.user) return respond({ error: 'Unauthenticated.' }, 401)
  const requestBody = await request.json().catch(() => null) as { attachmentId?: unknown } | null
  if (typeof requestBody?.attachmentId !== 'string') {
    return respond({ error: 'A valid attachment ID is required.' }, 400)
  }
  const { data: location, error: pathError } = await userClient.rpc('b_get_my_attachment_location', {
    p_attachment_id: requestBody.attachmentId,
  })
  if (pathError || !location || typeof location.path !== 'string' ||
      !['quarantine', 'medical-files', 'b-private-reports'].includes(location.bucket)) {
    return respond({ error: 'Attachment unavailable.' }, 404)
  }

  const serverClient = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const { data: signed, error: signError } = await serverClient.storage
    .from(location.bucket).createSignedUrl(location.path, 300)
  if (signError || !signed?.signedUrl) return respond({ error: 'Could not create private download.' }, 503)
  return respond({ url: signed.signedUrl, expiresAt: new Date(Date.now() + 300_000).toISOString() })
})
