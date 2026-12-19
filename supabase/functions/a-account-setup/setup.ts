interface Settings {
  url: string
  publicKey: string
  serviceKey: string
  portal: string
  admin: string
  enabled: boolean
  common: ReadonlySet<string>
}

// The demo only uses the local Supabase mail catcher and fictional addresses.
export function accountSetup(config: Settings, send: typeof fetch = fetch) {
  const local = /^http:\/\/(?:localhost|127\.0\.0\.1|kong|supabase_kong_[\w-]+|host\.docker\.internal)(?::\d+)?\/?$/
  async function call(path: string, body: object, key: string, token = key, method = 'POST') {
    return send(config.url.replace(/\/$/, '') + path, {
      method, redirect: 'error', signal: AbortSignal.timeout(10000),
      headers: { apikey: key, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  }
  const internal = (name: string, args: object) => call('/rest/v1/rpc/' + name, args, config.serviceKey)
  return async (req: Request) => {
    const origin = req.headers.get('origin')
    const website = origin === config.portal ? 'portal' : origin === config.admin ? 'admin' : null
    if (!origin || !website || !config.enabled || !local.test(config.url) || !local.test(origin) ||
        !config.serviceKey || !config.publicKey || config.portal === config.admin) {
      return new Response(null, { status: 403 })
    }
    const headers = {
      'Access-Control-Allow-Origin': origin, 'Vary': 'Origin', 'Cache-Control': 'no-store',
      'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
    }
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers })
    if (req.method !== 'POST') return new Response(null, { status: 405, headers })
    const reply = (code?: string) => Response.json(code ? { code } : { ok: true }, { headers })
    let temporary: string | undefined
    try {
      const raw = await req.text()
      if (raw.length > 4096) return reply('VALIDATION_FAILED')
      const input = JSON.parse(raw)
      if (input?.site !== website) return reply('FORBIDDEN')
      if (input.action === 'complete') {
        const { password, code } = input
        const match = typeof code === 'string' && /^(invite|recovery)\.([a-zA-Z0-9_-]{24,256})$/.exec(code)
        if (!match || typeof password !== 'string' || password.length < 10 || config.common.has(password.toLowerCase())) {
          return reply('VALIDATION_FAILED')
        }
        const purpose = match[1]
        const verified = await call('/auth/v1/verify', { type: purpose, token_hash: match[2] }, config.publicKey)
        if (!verified.ok) return reply('VALIDATION_FAILED')
        const auth = await verified.json()
        temporary = auth.access_token
        if (!temporary || !auth.user?.id) return reply('FORBIDDEN')
        const args = { principal: auth.user.id, website, purpose }
        const permitted = await internal('a_setup_eligible', args)
        if (!permitted.ok || await permitted.json() !== true) return reply('FORBIDDEN')
        const updated = await call('/auth/v1/user', { password }, config.publicKey, temporary, 'PUT')
        if (!updated.ok) return reply('VALIDATION_FAILED')
        const finished = await internal('a_finish_setup', args)
        return finished.ok ? reply() : reply('INVALID_TRANSITION')
      }
      const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : ''
      if (email.length > 254 || !/^[a-z0-9._+-]+@carelink\.invalid$/.test(email)) return reply('VALIDATION_FAILED')
      if (input.action === 'recover') {
        const allowed = await internal('a_recovery_request', { email, website })
        if (!allowed.ok) return reply('FORBIDDEN')
        if (await allowed.json() === true) {
          // Never disclose account existence or Auth delivery errors to the requester.
          await call('/auth/v1/recover', { email }, config.publicKey).catch(() => undefined)
        }
        return reply()
      }
      const bearer = req.headers.get('authorization')
      if (input.action !== 'invite' || website !== 'admin' || !bearer?.startsWith('Bearer ')) return reply('FORBIDDEN')
      const reservation = await call('/rest/v1/rpc/a_reserve_invite', {
        org_type: input.org_type, org_id: input.org_id, email,
      }, config.publicKey, bearer.slice(7))
      if (!reservation.ok) {
        const { message } = await reservation.json()
        return reply(['NOT_VERIFIED', 'DUPLICATE_ACTIVE_REQUEST', 'VALIDATION_FAILED'].includes(message)
          ? message : 'FORBIDDEN')
      }
      const invitation = await reservation.json()
      if (!invitation) return reply('FORBIDDEN')
      const invited = await call('/auth/v1/invite', { email }, config.serviceKey)
      if (!invited.ok) {
        await internal('a_cancel_invite', { invitation })
        return reply('INVALID_TRANSITION')
      }
      return reply()
    } catch {
      return reply('VALIDATION_FAILED')
    } finally {
      if (temporary) await call('/auth/v1/logout?scope=global', {}, config.publicKey, temporary).catch(() => undefined)
    }
  }
}
