import { describe, expect, it, vi } from 'vitest'
import { loginGuard } from '../supabase/functions/a-login-guard/login'

const config = {
  url: 'https://backend.invalid', publicKey: 'public', serviceKey: 'server-only',
  admin: 'https://admin.invalid', portal: 'https://portal.invalid', common: new Set(['common-pass']),
}
const form = { site: 'portal', email: ' User@example.invalid ', password: 'long-test-value', role: 'patient' }
const token = 'header.' + btoa(JSON.stringify({ session_id: 'session1' })) + '.signature'
const issued = { access_token: token, refresh_token: 'refresh', user: { id: 'user1' } }

function request(fields = {}, origin = config.portal, method = 'POST') {
  return new Request(config.url, { method, headers: { origin },
    body: method === 'POST' ? JSON.stringify({ ...form, ...fields }) : undefined })
}

function scenario(...responses: object[]) {
  const send = vi.fn<typeof fetch>(async () => Response.json(responses.shift() ?? {}))
  return { send, handle: loginGuard(config, send) }
}

describe('server login guard', () => {
  it('binds doctor reauthentication to a single emergency and category', async () => {
    const { send, handle } = scenario({ active: { role: 'doctor' } }, { attempt: 'a' }, issued, { ok: true }, {})
    const req = request({ role: 'doctor', confirmPrivate: { sessionId: 'emergency', category: 'lab' } })
    req.headers.set('authorization', 'Bearer header.' + btoa(JSON.stringify({ session_id: 'doctor' })) + '.sig')
    expect(await (await handle(req)).json()).toEqual({ confirmed: true })
    expect(send.mock.calls[4]?.[0]).toBe(config.url + '/rest/v1/rpc/a_confirm_private')
    expect(JSON.parse(String(send.mock.calls[4]?.[1]?.body))).toEqual({
      current_login: 'doctor', fresh_login: 'session1', target: 'emergency', category: 'lab',
    })
    expect(send.mock.calls[5]?.[0]).toBe(config.url + '/auth/v1/logout?scope=local')
  })

  it('rejects a wildcard or mixed confirmation before exchanging a password', async () => {
    const { send, handle } = scenario()
    for (const fields of [{ category: '*' }, { category: 'lab', confirmSuspension: 'other' }]) {
      const req = request({ ...fields, role: 'doctor', confirmPrivate: { sessionId: 'e', category: fields.category } })
      req.headers.set('authorization', 'Bearer test')
      expect(await (await handle(req)).json()).toEqual({ code: 'UNAUTHENTICATED' })
    }
    expect(send).not.toHaveBeenCalled()
  })

  function confirmation() {
    const req = request({ site: 'admin', role: 'main_admin', confirmSuspension: 'target' }, config.admin)
    req.headers.set('authorization', 'Bearer header.' + btoa(JSON.stringify({ session_id: 'original' })) + '.sig')
    return req
  }

  it('checks the original admin context before exchanging a confirmation password', async () => {
    const { send, handle } = scenario({ active: { role: 'hospital_admin' } })
    expect(await (await handle(confirmation())).json()).toEqual({ code: 'UNAUTHENTICATED' })
    expect(send).toHaveBeenCalledTimes(1)
    expect(send.mock.calls[0]?.[1]?.body).toBe(JSON.stringify({ website: 'admin' }))
  })

  it('binds confirmation to the original login and discards the temporary Auth token', async () => {
    const { send, handle } = scenario({ active: { role: 'main_admin' } }, { attempt: 'a' }, issued, { ok: true }, {})
    expect(await (await handle(confirmation())).json()).toEqual({ confirmed: true })
    expect(send.mock.calls[4]?.[0]).toBe(config.url + '/rest/v1/rpc/a_confirm_suspension')
    expect(send.mock.calls[4]?.[1]?.body).toBe(JSON.stringify({
      current_login: 'original', fresh_login: 'session1', target: 'target',
    }))
    expect(send.mock.calls[5]?.[0]).toBe(config.url + '/auth/v1/logout?scope=local')
    expect(send.mock.calls[5]?.[1]?.headers).toMatchObject({ Authorization: 'Bearer ' + token })
  })

  it('binds a Main Admin privileged operation to the current login and fresh password session', async () => {
    const operationId='00000000-0000-4000-8000-000000000099'
    const { send, handle } = scenario({ active: { role: 'main_admin' } }, { attempt: 'a' }, issued,
      { ok: true }, { ok: true, operationId, result: { status: 'suspended' } })
    const req=request({site:'admin',role:'main_admin',confirmAdminOperation:operationId},config.admin)
    req.headers.set('authorization','Bearer header.'+btoa(JSON.stringify({session_id:'original'}))+'.sig')
    expect(await (await handle(req)).json()).toEqual({confirmed:true,result:{ok:true,operationId,result:{status:'suspended'}}})
    expect(send.mock.calls[4]?.[0]).toBe(config.url+'/rest/v1/rpc/a_confirm_admin_operation')
    expect(JSON.parse(String(send.mock.calls[4]?.[1]?.body))).toEqual({
      current_login:'original',fresh_login:'session1',operation_id:operationId,
    })
    expect(send.mock.calls[5]?.[0]).toBe(config.url+'/auth/v1/logout?scope=local')
  })

  it('separates the two origins and role lists before contacting Auth', async () => {
    const { send, handle } = scenario()
    expect((await handle(request({}, 'https://untrusted.invalid'))).status).toBe(403)
    expect((await handle(request({}, config.admin, 'OPTIONS'))).status).toBe(204)
    for (const input of [request({}, config.admin), request({ role: 'main_admin' })]) {
      expect(await (await handle(input)).json()).toEqual({ code: 'UNAUTHENTICATED' })
    }
    expect(send).not.toHaveBeenCalled()
  })

  it('respects lockout before exchanging credentials', async () => {
    const { send, handle } = scenario({ code: 'RATE_LIMITED' })
    expect(await (await handle(request())).json()).toEqual({ code: 'RATE_LIMITED' })
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('rejects an oversized streamed body before contacting Auth or the database', async () => {
    const { send, handle } = scenario()
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(4096).fill(0x20))
        controller.enqueue(new Uint8Array(1).fill(0x20))
        controller.close()
      },
    })
    const response = await handle(new Request(config.url, {
      method: 'POST', headers: { origin: config.portal, 'content-type': 'application/json' }, body,
      // A streaming request has no trustworthy Content-Length; the handler must count bytes.
      duplex: 'half',
    } as RequestInit))
    expect(response.status).toBe(413)
    expect(send).not.toHaveBeenCalled()
  })

  it.each(['short', 'Common-Pass'])('records a weak password attempt without forwarding it to Auth', async password => {
    const { send, handle } = scenario({ attempt: 'a1' }, { code: 'UNAUTHENTICATED' })
    expect(await (await handle(request({ password }))).json()).toEqual({ code: 'UNAUTHENTICATED' })
    expect(send).toHaveBeenCalledTimes(2)
    expect(JSON.stringify(send.mock.calls)).not.toContain(password)
    expect(send.mock.calls[1]?.[1]?.body).toBe(JSON.stringify({ attempt: 'a1', principal: null, auth_session: null }))
  })

  it('takes the user and session only from the Auth response and returns only the approved tokens', async () => {
    const { send, handle } = scenario({ attempt: 'a1' }, issued, { ok: true })
    const res = await handle(request({ principal: 'other', auth_session: 'wrong' }))
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(await res.json()).toEqual({ access_token: token, refresh_token: 'refresh' })
    const args = send.mock.calls
    expect(args[0]?.[1]?.body).toBe(JSON.stringify({ email: 'user@example.invalid', website: 'portal', wanted: 'patient' }))
    expect(args[1]?.[1]?.headers).toMatchObject({ apikey: config.publicKey })
    expect(args[2]?.[1]?.body).toBe(JSON.stringify({ attempt: 'a1', principal: 'user1', auth_session: 'session1' }))
  })

  it('discards a valid Auth token when the account is suspended', async () => {
    const { send, handle } = scenario({ attempt: 'a1' }, issued, { code: 'ACCOUNT_SUSPENDED' })
    expect(await (await handle(request())).json()).toEqual({ code: 'ACCOUNT_SUSPENDED' })
    expect(send.mock.calls[3]?.[0]).toBe(config.url + '/auth/v1/logout?scope=local')
  })
})
