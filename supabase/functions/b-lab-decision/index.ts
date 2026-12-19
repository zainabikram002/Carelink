import { createClient } from 'npm:@supabase/supabase-js@2'
import { corsHeadersFor, corsJson, corsText, parseAllowedOrigins, preflightResponse } from '../b-shared/cors.ts'
import { acceptWithStorage } from './storage-orchestration.ts'

type Location = { token: string; path: string; sourceBucket: string; mimeType: string; fileBytes: number; sha256: string }

Deno.serve(async request => {
  const origins = parseAllowedOrigins(Deno.env.get('B_ALLOWED_ORIGINS') ?? '')
  const preflight = preflightResponse(request, origins)
  if (preflight) return preflight
  if (!corsHeadersFor(request.headers.get('origin'), origins)) {
    return corsJson(request, origins, { error: 'Origin is not allowed.' }, 403)
  }
  const respond = (body: unknown, status = 200) => corsJson(request, origins, body, status)
  if (request.method !== 'POST') return corsText(request, origins, 'Method not allowed', 405)

  const accessToken = request.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1]
  const url = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !anonKey || !serviceKey) return respond({ error: 'Report decision service is not configured.' }, 503)
  if (!accessToken) return respond({ error: 'Unauthenticated.' }, 401)

  const userClient = createClient(url, anonKey, {
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: authData, error: authError } = await userClient.auth.getUser(accessToken)
  if (authError || !authData.user) return respond({ error: 'Unauthenticated.' }, 401)
  const input = await request.json().catch(() => null) as { id?: unknown; decision?: unknown; reason?: unknown } | null
  if (typeof input?.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(input.id) ||
      !['accept', 'decline'].includes(String(input.decision))) {
    return respond({ error: 'A report and valid decision are required.' }, 400)
  }
  const reason = typeof input.reason === 'string' ? input.reason.trim() : ''
  if (input.decision === 'decline') {
    const { data, error } = await userClient.rpc('b_decide_lab_submission', {
      p_id: input.id, p_decision: 'decline', p_reason: reason,
    })
    if (error) return respond({ error: error.message }, 400)
    return respond(data)
  }

  const serviceClient = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
  let reservation: Location | null = null
  try {
    const { result, cleanupPending } = await acceptWithStorage({
    begin: async () => {
      const { data, error } = await serviceClient.rpc('b_begin_lab_acceptance', {
        p_id: input.id, p_patient_user_id: authData.user.id,
      })
      if (error) throw new Error(error.message)
      if (data?.alreadyAccepted === true) return { alreadyAccepted: true }
      reservation = data as Location
      return {
        alreadyAccepted: false,
        token: reservation.token,
        patientId: data.patientId,
        path: reservation.path,
        sourceBucket: reservation.sourceBucket,
        mimeType: reservation.mimeType,
        fileBytes: reservation.fileBytes,
        sha256: reservation.sha256,
      }
    },
    download: async (bucket, path) => {
      const { data, error } = await serviceClient.storage.from(bucket).download(path)
      if (error || !data) throw new Error('SOURCE_ATTACHMENT_UNAVAILABLE')
      const bytes = new Uint8Array(await data.arrayBuffer())
      if (!reservation || bytes.byteLength !== reservation.fileBytes) throw new Error('SOURCE_FILE_SIZE_MISMATCH')
      return bytes
    },
    upload: async (bucket, path, bytes, mimeType) => {
      const { error } = await serviceClient.storage.from(bucket).upload(path, bytes, {
        contentType: mimeType, upsert: false,
      })
      if (!error) return 'uploaded'
      const { data: existing, error: readError } = await serviceClient.storage.from(bucket).download(path)
      if (readError || !existing) throw new Error('DESTINATION_UPLOAD_FAILED')
      return 'already_exists'
    },
    readExisting: async (bucket, path) => {
      const { data, error } = await serviceClient.storage.from(bucket).download(path)
      if (error || !data) throw new Error('DESTINATION_FILE_UNAVAILABLE')
      return new Uint8Array(await data.arrayBuffer())
    },
    remove: async (bucket, path) => {
      const { error } = await serviceClient.storage.from(bucket).remove([path])
      if (error) throw new Error('STORAGE_CLEANUP_FAILED')
    },
    finalize: async token => {
      const { data, error } = await serviceClient.rpc('b_finalize_lab_acceptance', {
        p_id: input.id, p_token: token, p_patient_user_id: authData.user.id,
      })
      if (error) throw new Error(error.message)
      return data
    },
    abort: async token => {
      const { error } = await serviceClient.rpc('b_abort_lab_acceptance', { p_id: input.id, p_token: token })
      if (error) throw new Error(error.message)
    },
    markSourceCleaned: async () => {
      const { error } = await serviceClient.rpc('b_mark_lab_source_cleaned', { p_id: input.id })
      if (error) throw new Error(error.message)
    },
    })
    return respond({ ...((result ?? {}) as Record<string, unknown>), cleanupPending })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'REPORT_ACCEPTANCE_FAILED'
    const status = message.includes('FORBIDDEN') || message.includes('PATIENT_REQUIRED') ? 403
      : message.includes('NOT_PENDING') || message.includes('IN_PROGRESS') ? 409 : 503
    return respond({ error: message }, status)
  }
})
