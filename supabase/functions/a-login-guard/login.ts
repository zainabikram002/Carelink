interface Settings {
  url: string
  publicKey: string
  serviceKey: string
  portal: string
  admin: string
  common: ReadonlySet<string>
}

const roles = { portal: ['patient', 'doctor', 'lab_staff'], admin: ['hospital_admin', 'main_admin'] }
const denied = { code: 'UNAUTHENTICATED' }
const maxRequestBytes = 4096

async function readBoundedText(request: Request): Promise<string | null> {
  if (!request.body) return null
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > maxRequestBytes) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
}

// Parse tokens only after the password endpoint or authenticated state RPC verifies them.
function sessionId(token: string) {
  const payload = token.split('.')[1]
  if (!payload) throw new Error('Missing token payload')
  const claims = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')))
  if (typeof claims.session_id !== 'string') throw new Error('Missing session')
  return claims.session_id
}

export function loginGuard(config: Settings, send: typeof fetch = fetch) {
  async function post(path: string, body: object, key: string, token = key) {
    return send(config.url + path, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000),
      headers: { apikey: key, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  }

  async function rpc(name: string, body: object) {
    const result = await post('/rest/v1/rpc/' + name, body, config.serviceKey)
    if (!result.ok) throw new Error('Guard unavailable')
    return await result.json()
  }

  return async (request: Request) => {
    const origin = request.headers.get('origin')
    const website = origin === config.admin ? 'admin' : origin === config.portal ? 'portal' : null
    if (!origin || !website || config.portal === config.admin || !config.url ||
      !config.publicKey || !config.serviceKey) return Response.json(denied, { status: 403 })
    const headers = {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Cache-Control': 'no-store',
      'Vary': 'Origin',
    }
    if (request.method === 'OPTIONS') return new Response(null, { headers, status: 204 })
    const reply = (body: object, status = 200) => Response.json(body, { headers, status })
    if (request.method !== 'POST') return reply(denied, 405)
    let discard: string | undefined
    try {
      const raw = await readBoundedText(request)
      if (raw === null) return reply(denied, 413)
      const input = JSON.parse(raw)
      if (typeof input?.email !== 'string' || typeof input.password !== 'string' ||
          !roles[website].includes(input.role) || input.site !== website) return reply(denied)
      const email = input.email.trim().toLowerCase()
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 320) return reply(denied)
      let currentLogin: string | undefined
      const privateStep = input.confirmPrivate !== undefined
      const suspensionStep = input.confirmSuspension !== undefined
      const adminOperationStep = input.confirmAdminOperation !== undefined
      const confirmationSteps = [privateStep, suspensionStep, adminOperationStep].filter(Boolean).length
      if (confirmationSteps > 1) return reply(denied)
      if (privateStep || suspensionStep || adminOperationStep) {
        const bearer = request.headers.get('authorization')
        if (!bearer?.startsWith('Bearer ')) return reply(denied)
        if (privateStep) {
          if (website !== 'portal' || input.role !== 'doctor' || suspensionStep || adminOperationStep ||
              typeof input.confirmPrivate?.sessionId !== 'string' || !input.confirmPrivate.sessionId ||
              !['consultation', 'diagnosis', 'prescription', 'lab', 'imaging', 'review']
                .includes(input.confirmPrivate.category)) return reply(denied)
        } else if (adminOperationStep) {
          if (website !== 'admin' || input.role !== 'main_admin' || typeof input.confirmAdminOperation !== 'string' ||
              !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(input.confirmAdminOperation)) return reply(denied)
        } else if (website !== 'admin' || input.role !== 'main_admin' ||
          typeof input.confirmSuspension !== 'string' || !input.confirmSuspension) return reply(denied)
        const current = bearer.slice(7)
        const state = await post('/rest/v1/rpc/a_session_state', { website }, config.publicKey, current)
        if (!state.ok || (await state.json())?.active?.role !== input.role) return reply(denied)
        currentLogin = sessionId(current)
      }
      const reservation = await rpc('a_begin_login', { email, website, wanted: input.role })
      if (!reservation.attempt) return reply(reservation.code === 'RATE_LIMITED' ? { code: 'RATE_LIMITED' } : denied)

      let tokens
      if (input.password.length >= 10 && !config.common.has(input.password.toLowerCase())) {
        const result = await post('/auth/v1/token?grant_type=password',
          { email, password: input.password }, config.publicKey)
        if (result.ok) {
          tokens = await result.json()
          discard = tokens.access_token
        } else if (result.status >= 500 || result.status === 429) {
          return reply({ code: 'RATE_LIMITED' })
        }
      }
      const checked = await rpc('a_finish_login', {
        attempt: reservation.attempt, principal: tokens?.user?.id ?? null,
        auth_session: discard ? sessionId(discard) : null,
      })
      if (checked.ok !== true || !discard || !tokens?.refresh_token) {
        return reply(checked.code === 'ACCOUNT_SUSPENDED' ? { code: checked.code } : denied)
      }
      if (currentLogin) {
        const endpoint = privateStep ? 'a_confirm_private' : adminOperationStep ? 'a_confirm_admin_operation' : 'a_confirm_suspension'
        const confirmed = await post('/rest/v1/rpc/' + endpoint, {
          current_login: currentLogin, fresh_login: sessionId(discard),
          target: privateStep ? input.confirmPrivate.sessionId : input.confirmSuspension,
          category: privateStep ? input.confirmPrivate.category : undefined,
          operation_id: adminOperationStep ? input.confirmAdminOperation : undefined,
        }, config.serviceKey)
        // The temporary login is always discarded in finally, including on success.
        if (!confirmed.ok) return reply({ code: 'REAUTH_REQUIRED' })
        if (adminOperationStep) {
          const result = await confirmed.json().catch(() => null)
          return result?.ok === true && result.operationId === input.confirmAdminOperation && result.result ? reply({ confirmed: true, result }) : reply({ code: 'REAUTH_REQUIRED' })
        }
        return reply({ confirmed: true })
      }
      const approved = { access_token: discard, refresh_token: tokens.refresh_token }
      discard = undefined
      return reply(approved)
    } catch {
      return reply(denied, 400)
    } finally {
      if (discard) {
        // A rejected Auth token never goes to the client, even if cleanup fails.
        await post('/auth/v1/logout?scope=local', {}, config.publicKey, discard).catch(() => undefined)
      }
    }
  }
}
