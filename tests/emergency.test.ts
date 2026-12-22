import { describe, expect, it, vi } from 'vitest'
import { emergencyOpen } from '../supabase/functions/a-emergency-open/open'
import { createSupabaseApi } from '../src/data/supabase'

const portal = 'https://portal.invalid'
const url = 'https://supabase.invalid'
const payload = {
  category: 'unconscious' as const, acknowledged: true as const,
  ctx: { type: 'hospital' as const, id: '10000000-0000-4000-8000-000000000030' },
  reason: 'Synthetic emergency declaration', patientRef: 'synthetic-reference',
}
function request(origin: string, token?: string) {
  const headers = new Headers({ origin, 'content-type': 'application/json' })
  if (token) headers.set('authorization', token)
  return new Request(url, { method: 'POST', headers, body: JSON.stringify(payload) })
}

describe('emergency access boundary', () => {
  it('rejects incomplete declarations in the adapter before opening the client', async () => {
    const api = createSupabaseApi('portal')
    await expect(api.access.openEmergency({ ...payload, reason: 'short' }))
      .rejects.toMatchObject({ code: 'VALIDATION_FAILED' })
  })

  it('forwards only a portal request with caller authorization and an unprivileged API key', async () => {
    const send = vi.fn<typeof fetch>(async () => Response.json({ scope: 'summary' }))
    const handle = emergencyOpen(url, 'public', portal, send)
    expect((await handle(request('https://admin.invalid', 'Bearer test'))).status).toBe(403)
    expect((await handle(request(portal))).status).toBe(403)
    expect(send).not.toHaveBeenCalled()
    const response = await handle(request(portal, 'Bearer test'))
    expect(await response.json()).toEqual({ scope: 'summary' })
    expect(send.mock.calls[0]?.[0]).toBe(url + '/rest/v1/rpc/a_open_emergency')
    expect(send.mock.calls[0]?.[1]?.headers).toMatchObject({ apikey: 'public', Authorization: 'Bearer test' })
    expect(send.mock.calls[0]?.[1]?.body).toBe(JSON.stringify({ payload }))
  })

  it('strips internal error details and recognizes only approved failure codes', async () => {
    for (const message of ['IDENTITY_MISMATCH', 'internal SQL error']) {
      const handle = emergencyOpen(url, 'public', portal,
        async () => Response.json({ message, details: 'sensitive' }, { status: 400 }))
      expect(await (await handle(request(portal, 'Bearer test'))).json())
        .toEqual({ code: message === 'IDENTITY_MISMATCH' ? message : 'FORBIDDEN' })
    }
  })
})
