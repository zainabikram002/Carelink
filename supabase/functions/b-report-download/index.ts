import { createClient } from 'npm:@supabase/supabase-js@2'
import { corsHeadersFor, corsJson, corsText, parseAllowedOrigins, preflightResponse } from '../b-shared/cors.ts'
import { doctorUrlLifetime, hasDoctorUrlBudget } from './url-lifetime.ts'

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
  const declaredLength = Number(request.headers.get('content-length') ?? 0)
  if (!Number.isFinite(declaredLength) || declaredLength > 1024) {
    return respond({ error: 'Invalid request.' }, 413)
  }
  let body = ''
  const reader = request.body?.getReader()
  if (!reader) return respond({ error: 'Invalid request.' }, 400)
  try {
    const decoder = new TextDecoder()
    let size = 0
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > 1024) return respond({ error: 'Invalid request.' }, 413)
      body += decoder.decode(value, { stream: true })
    }
    body += decoder.decode()
  } catch {
    return respond({ error: 'Invalid request.' }, 400)
  } finally {
    await reader.cancel().catch(() => {})
  }
  let requestBody: { attachmentId?: unknown } | null
  try { requestBody = JSON.parse(body) as { attachmentId?: unknown } }
  catch { return respond({ error: 'Invalid request.' }, 400) }
if (typeof requestBody?.attachmentId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestBody.attachmentId)) {
    return respond({ error: 'A valid attachment ID is required.' }, 400)
  }
  const { data: location, error: pathError } = await userClient.rpc('b_get_my_attachment_location', {
    p_attachment_id: requestBody.attachmentId,
  })
  if (pathError || !location || typeof location.path !== 'string' ||
      !['patient', 'doctor'].includes(location.audience) ||
      !['quarantine', 'medical-files', 'b-private-reports'].includes(location.bucket)) {
    return respond({ error: 'Attachment unavailable.' }, 404)
  }

  let ttlSeconds = 300
  let doctorLifetime: ReturnType<typeof doctorUrlLifetime>
  if (location.audience === 'doctor') {
    doctorLifetime = typeof location.expiresAt === 'string'
      ? doctorUrlLifetime(location.expiresAt)
      : undefined
    if (!doctorLifetime) {
      return respond({ error: 'Attachment access is no longer authorized.' }, 403)
    }
    ttlSeconds = doctorLifetime.ttlSeconds
  }

  const signingStartedAt = Date.now()
  if (doctorLifetime && !hasDoctorUrlBudget(doctorLifetime, signingStartedAt)) {
    return respond({ error: 'Attachment access is no longer authorized.' }, 403)
  }
  const serverClient = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const { data: signed, error: signError } = await serverClient.storage
    .from(location.bucket).createSignedUrl(location.path, ttlSeconds)
  if (signError || !signed?.signedUrl) return respond({ error: 'Could not create private download.' }, 503)
  if (doctorLifetime && !hasDoctorUrlBudget(doctorLifetime)) {
    return respond({ error: 'Attachment access is no longer authorized.' }, 403)
  }
  const { error: auditError } = await userClient.rpc('b_log_my_attachment_url_issued', {
    p_attachment_id: requestBody.attachmentId,
  })
  if (auditError) return respond({ error: 'Attachment access is no longer authorized.' }, 403)
  if (doctorLifetime && !hasDoctorUrlBudget(doctorLifetime)) {
    return respond({ error: 'Attachment access is no longer authorized.' }, 403)
  }
  const expiresAt = signingStartedAt + ttlSeconds * 1000
  if (expiresAt <= Date.now()) return respond({ error: 'Attachment access is no longer authorized.' }, 403)
  return respond({ url: signed.signedUrl, expiresAt: new Date(expiresAt).toISOString() })
})
