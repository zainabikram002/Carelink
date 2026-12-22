import { createClient } from 'npm:@supabase/supabase-js@2'
import { validateReportContent } from '../b-external-upload/file-validation.ts'
import { corsHeadersFor, corsJson, corsText, parseAllowedOrigins, preflightResponse } from '../b-shared/cors.ts'

const maximumBytes = 10 * 1024 * 1024
const maximumRequestBytes = maximumBytes + 64_000

async function readBoundedBody(request: Request): Promise<ArrayBuffer | null> {
  if (!request.body) return null
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > maximumRequestBytes) {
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
  if (!url || !anonKey || !serviceKey) return respond({ error: 'Lab submission service is not configured.' }, 503)
  if (!accessToken) return respond({ error: 'Unauthenticated.' }, 401)
  const contentLength = request.headers.get('content-length')
  if (contentLength && (!/^\d+$/.test(contentLength) || Number(contentLength) > maximumRequestBytes)) {
    return respond({ error: 'Report is too large.' }, 413)
  }

  const userClient = createClient(url, anonKey, {
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: authData, error: authError } = await userClient.auth.getUser(accessToken)
  if (authError || !authData.user) return respond({ error: 'Unauthenticated.' }, 401)

  const boundedBody = await readBoundedBody(request)
  if (!boundedBody) return respond({ error: 'Report is too large.' }, 413)
  const form = await new Request(request.url, { method: 'POST', headers: request.headers, body: boundedBody })
    .formData().catch(() => null)
  const file = form?.get('file')
  const carelinkId = String(form?.get('carelinkId') ?? '').trim()
  const testName = String(form?.get('testName') ?? '').trim()
  const testDate = String(form?.get('testDate') ?? '')
  const type = String(form?.get('type') ?? '')
  const notes = String(form?.get('notes') ?? '')
  const duplicateConfirmed = form?.get('duplicateConfirmed') === 'true'
  if (!(file instanceof File) || !carelinkId || !testName || !/^\d{4}-\d{2}-\d{2}$/.test(testDate) ||
      !['lab', 'imaging'].includes(type)) {
    return respond({ error: 'Check the report details and file.' }, 400)
  }
  if (file.size < 1 || file.size > maximumBytes) return respond({ error: 'Report must be between 1 byte and 10 MB.' }, 413)
  const prefix = new Uint8Array(await file.slice(0, 8).arrayBuffer())
  const validation = validateReportContent(file.type, file.size, prefix)
  if (validation) return respond({ error: validation }, 415)
  const content = new Uint8Array(await file.arrayBuffer())

  const { data: context, error: contextError } = await userClient.rpc('b_get_my_lab_submission_context', {
    p_carelink_id: carelinkId,
    p_test_name: testName,
    p_test_date: testDate,
    p_duplicate_confirmed: duplicateConfirmed,
  })
  if (!contextError && context?.duplicate === true) return respond({ duplicate: true })
  if (contextError || !context?.patientId || !context?.laboratoryId || context.staffUserId !== authData.user.id) {
    return respond({ error: 'Verify the patient again before submitting.' }, 403)
  }

  const extension = file.type === 'application/pdf' ? 'pdf' : file.type === 'image/jpeg' ? 'jpg' : 'png'
  const objectPath = `${context.patientId}/${crypto.randomUUID()}.${extension}`
  const digest = await crypto.subtle.digest('SHA-256', content)
  const sha256 = [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, '0')).join('')
  const serverClient = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const { error: uploadError } = await serverClient.storage.from('quarantine').upload(objectPath, content, {
    contentType: file.type,
    upsert: false,
  })
  if (uploadError) return respond({ error: 'Private report upload failed.' }, 503)

  const { data, error } = await serverClient.rpc('b_create_lab_submission', {
    p_staff_user_id: authData.user.id,
    p_laboratory_id: context.laboratoryId,
    p_patient_id: context.patientId,
    p_test_name: testName,
    p_test_date: testDate,
    p_record_type: type,
    p_notes: notes,
    p_object_path: objectPath,
    p_file_mime: file.type,
    p_file_bytes: file.size,
    p_file_sha256: sha256,
    p_duplicate_confirmed: duplicateConfirmed,
  })
  if (error) {
    await serverClient.storage.from('quarantine').remove([objectPath])
    return respond({ error: 'Could not save the laboratory report.' }, 503)
  }
  if (data?.duplicate === true) {
    await serverClient.storage.from('quarantine').remove([objectPath])
    return respond({ duplicate: true })
  }
  return respond(data, 201)
})
