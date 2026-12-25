import { describe, expect, it, vi } from 'vitest'
import { accountSetup } from '../supabase/functions/a-account-setup/setup'

const config = {
  url: 'http://kong:8000', portal: 'http://127.0.0.1:5173', admin: 'http://127.0.0.1:5174',
  enabled: true, publicKey: 'public', serviceKey: 'server-only', common: new Set(['common-test']),
}
const email = 'staff@carelink.invalid'
function request(input: object, site: 'portal' | 'admin' = 'portal') {
  return new Request(config.url, {
    headers: { origin: config[site], authorization: 'Bearer caller' },
    method: 'POST', body: JSON.stringify({ site, ...input }),
  })
}
function scenario(...responses: Response[]) {
  const send = vi.fn<typeof fetch>(async () => responses.shift() ?? new Response(null, { status: 204 }))
  return { send, handle: accountSetup(config, send) }
}
const invite = { action: 'invite', email, org_type: 'laboratory', org_id: 'lab' }
const complete = { action: 'complete', password: 'test-new-password', code: 'recovery.' + 'x'.repeat(32) }
const session = { access_token: 'temporary', user: { id: 'verified' } }

describe('fictional account setup', () => {
  it('rejects hosted endpoints, disabled mail capture and external addresses', async () => {
    const { send, handle } = scenario()
    for (const overrides of [{ url: 'https://example.supabase.co' }, { enabled: false }]) {
      expect((await accountSetup({ ...config, ...overrides }, send)(request(invite, 'admin'))).status).toBe(403)
    }
    expect(await (await handle(request({ action: 'recover', email: 'someone@example.org' }))).json())
      .toEqual({ code: 'VALIDATION_FAILED' })
    expect(send).not.toHaveBeenCalled()
  })

  it('returns identical responses for absent, rate-limited and eligible users', async () => {
    for (const allowed of [false, true]) {
      const { send, handle } = scenario(Response.json(allowed), Response.json({ error: 'internal' }, { status: 400 }))
      const response = await handle(request({ action: 'recover', email }))
      expect(response.headers.get('cache-control')).toBe('no-store')
      expect(await response.json()).toEqual({ ok: true })
      expect(send).toHaveBeenCalledTimes(allowed ? 2 : 1)
    }
  })

  it('checks admin authority with the caller token before using any privileged key', async () => {
    const { send, handle } = scenario(Response.json({ message: 'FORBIDDEN' }, { status: 403 }))
    expect(await (await handle(request(invite))).json()).toEqual({ code: 'FORBIDDEN' })
    expect(await (await handle(request(invite, 'admin'))).json()).toEqual({ code: 'FORBIDDEN' })
    expect(send).toHaveBeenCalledTimes(1)
    expect(send.mock.calls[0]?.[1]?.headers).toMatchObject({ Authorization: 'Bearer caller', apikey: 'public' })
  })

  it('cancels an invitation when Auth refuses delivery', async () => {
    const { send, handle } = scenario(Response.json('reservation'), new Response(null, { status: 400 }))
    expect(await (await handle(request(invite, 'admin'))).json()).toEqual({ code: 'INVALID_TRANSITION' })
    expect(send.mock.calls[2]?.[0]).toBe(config.url + '/rest/v1/rpc/a_cancel_invite')
  })

  it('rejects weak passwords and the mock OTP before verification', async () => {
    const { send, handle } = scenario()
    for (const fields of [{ code: '123456' }, { password: 'short' }, { password: 'Common-Test' }]) {
      expect(await (await handle(request({ ...complete, ...fields }))).json()).toEqual({ code: 'VALIDATION_FAILED' })
    }
    expect(send).not.toHaveBeenCalled()
  })

  it('does not change the password when the verified identity is ineligible', async () => {
    const { send, handle } = scenario(Response.json(session), Response.json(false))
    expect(await (await handle(request(complete))).json()).toEqual({ code: 'FORBIDDEN' })
    expect(send.mock.calls.map(x => x[0])).not.toContain(config.url + '/auth/v1/user')
    expect(send.mock.calls[2]?.[0]).toContain('/logout')
  })

  it.each(['invite', 'recovery'])('completes %s using only the verified user and releases the token', async purpose => {
    const { send, handle } = scenario(Response.json(session), Response.json(true), Response.json({}))
    const result = await handle(request({ ...complete, code: purpose + '.' + 'x'.repeat(32), principal: 'forged' }))
    expect(await result.json()).toEqual({ ok: true })
    expect(send.mock.calls[2]?.[1]?.headers).toMatchObject({ Authorization: 'Bearer temporary', apikey: 'public' })
    expect(send.mock.calls[2]?.[1]?.method).toBe('PUT')
    expect(JSON.parse(String(send.mock.calls[3]?.[1]?.body))).toEqual({ principal: 'verified', website: 'portal', purpose })
    expect(send.mock.calls[4]?.[0]).toContain('/logout')
  })
})
