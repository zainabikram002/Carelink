import { createClient } from 'npm:@supabase/supabase-js@2'
import { validateReportContent } from './file-validation.ts'
import { corsHeadersFor, corsJson, corsText, parseAllowedOrigins, preflightResponse } from '../b-shared/cors.ts'

const maximumBytes = 10 * 1024 * 1024

async function readBoundedBody(request: Request, maxBytes: number): Promise<ArrayBuffer | null> {
  if (!request.body) return null
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > maxBytes) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }
  const body = new ArrayBuffer(total)
  const view = new Uint8Array(body)
  let offset = 0
  for (const chunk of chunks) {
    view.set(chunk, offset)
    offset += chunk.byteLength
  }
  return body
}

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
  if (!url || !anonKey || !serviceKey) return respond({ error: 'Upload service is not configured.' }, 503)
  if (!accessToken) return respond({ error: 'Unauthenticated.' }, 401)
  const rawLength = request.headers.get('content-length')
  const contentLength = rawLength === null ? null : Number(rawLength)
  if (contentLength !== null && (!Number.isFinite(contentLength) || contentLength > maximumBytes + 64_000)) {
    return respond({ error: 'File is too large.' }, 413)
  }

  const userClient = createClient(url, anonKey, {
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: authData, error: authError } = await userClient.auth.getUser(accessToken)
  if (authError || !authData.user) return respond({ error: 'Unauthenticated.' }, 401)
  const boundedBody = await readBoundedBody(request, maximumBytes + 64_000)
  if (!boundedBody) return respond({ error: 'Request body exceeds the upload limit.' }, 413)
  const form = await new Request(request.url, { method: 'POST', headers: request.headers, body: boundedBody })
    .formData().catch(() => null)
  const file = form?.get('file')
  if (!(file instanceof File)) return respond({ error: 'A report file is required.' }, 400)
  if (file.size < 1 || file.size > maximumBytes) return respond({ error: 'File must be 10 MB or smaller.' }, 413)
  const prefix = new Uint8Array(await file.slice(0, 8).arrayBuffer())
  const validationError = validateReportContent(file.type, file.size, prefix)
  if (validationError) return respond({ error: validationError }, validationError.includes('10 MB') ? 413 : 415)
  const bytes = new Uint8Array(await file.arrayBuffer())

  const { data: patientId, error: patientError } = await userClient.rpc('b_my_patient_id')
  if (patientError || typeof patientId !== 'string') return respond({ error: 'Active patient role required.' }, 403)
  const extension = file.type === 'application/pdf' ? 'pdf' : file.type === 'image/jpeg' ? 'jpg' : 'png'
  const objectPath = `${patientId}/${crypto.randomUUID()}.${extension}`
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  const sha256 = [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, '0')).join('')
  const serverClient = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const { error: uploadError } = await serverClient.storage.from('b-private-reports').upload(objectPath, bytes, {
    contentType: file.type, upsert: false,
  })
  if (uploadError) return respond({ error: 'Private file upload failed.' }, 503)

  const { data, error } = await serverClient.rpc('b_create_external_upload', {
    p_patient_id: patientId,
    p_user_id: authData.user.id,
    p_title: String(form?.get('title') ?? ''),
    p_lab_name: String(form?.get('labName') ?? ''),
    p_description: String(form?.get('description') ?? ''),
    p_test_name: String(form?.get('testName') ?? ''),
    p_test_date: String(form?.get('testDate') ?? ''),
    p_object_path: objectPath,
    p_file_mime: file.type,
    p_file_bytes: file.size,
    p_file_sha256: sha256,
  })
  if (error) {
    await serverClient.storage.from('b-private-reports').remove([objectPath])
    return respond({ error: 'Could not save the uploaded report.' }, 503)
  }
  return respond(data, 201)
})
