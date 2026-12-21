import { createClient } from 'npm:@supabase/supabase-js@2'
import { corsHeadersFor, corsJson, corsText, parseAllowedOrigins, preflightResponse } from '../b-shared/cors.ts'
import { createAttachmentDownload, parseDownloadRequest } from './download.ts'

Deno.serve(async request => {
  const allowedOrigins = parseAllowedOrigins(Deno.env.get('B_ALLOWED_ORIGINS') ?? '')
  const preflight = preflightResponse(request, allowedOrigins)
  if (preflight) return preflight
  if (!corsHeadersFor(request.headers.get('origin'), allowedOrigins)) {
    return corsJson(request, allowedOrigins, { error: 'Request unavailable.' }, 403)
  }
  const respond = (body: unknown, status = 200) => {
    const response = corsJson(request, allowedOrigins, body, status)
    response.headers.set('Cache-Control', 'no-store, max-age=0')
    response.headers.set('Pragma', 'no-cache')
    response.headers.set('X-Content-Type-Options', 'nosniff')
    return response
  }
  if (request.method !== 'POST') return corsText(request, allowedOrigins, 'Method not allowed', 405)

  const authorization = request.headers.get('authorization')
  const accessToken = authorization?.match(/^Bearer\s+(.+)$/i)?.[1]
  const url = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!accessToken || !url || !anonKey || !serviceKey) {
    return respond({ error: 'Attachment unavailable.' }, 401)
  }

  const body = await parseDownloadRequest(request)
  if (!body.ok) return respond({ error: 'Attachment unavailable.' }, body.status)

  const userClient = createClient(url, anonKey, {
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: authData, error: authError } = await userClient.auth.getUser(accessToken)
  if (authError || !authData.user) return respond({ error: 'Attachment unavailable.' }, 401)
  const serverClient = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })

  try {
    const result = await createAttachmentDownload(body, {
      prepare: async requestBody => {
        const { data, error } = requestBody.sessionId && requestBody.workplaceId
          ? await userClient.rpc('b_get_my_attachment_location', {
            p_attachment_id: requestBody.attachmentId,
            p_session_id: requestBody.sessionId,
            p_workplace_id: requestBody.workplaceId,
          })
          : await userClient.rpc('b_get_my_attachment_location', {
            p_attachment_id: requestBody.attachmentId,
          })
        if (error) throw error
        return data
      },
      consume: async ticket => {
        const { data, error } = await serverClient.rpc('b_consume_attachment_download_ticket', {
          p_ticket: ticket,
        })
        if (error) throw error
        return data
      },
      sign: async (bucket, path, seconds) => {
        const { data, error } = await serverClient.storage.from(bucket).createSignedUrl(path, seconds, {
          download: true,
        })
        if (error) throw error
        return data?.signedUrl ?? null
      },
      confirm: async ticket => {
        const { data, error } = await userClient.rpc('b_confirm_my_attachment_download', { p_ticket: ticket })
        return error ? null : data
      },
    }, Deno.env.get('B_DOCTOR_REPORT_DOWNLOADS_ENABLED') === 'true')
    return respond(result)
  } catch {
    // SQL, Storage, ticket and audit details stay out of the browser response.
    return respond({ error: 'Attachment unavailable.' }, 404)
  }
})
