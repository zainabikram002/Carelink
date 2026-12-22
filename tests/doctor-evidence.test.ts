import { expect, test, vi } from 'vitest'
import { doctorEvidenceViewer } from '../supabase/functions/a-doctor-evidence/viewer'

const config = { admin: 'https://admin.invalid', enabled: true }
const verificationId = '00000000-0000-4000-8000-000000000003'
function req(body: unknown, origin = config.admin, token = 'admin-token') {
  return new Request('https://edge.invalid', { method: 'POST', headers: {
    origin, authorization: `Bearer ${token}`, 'content-type': 'application/json',
  }, body: JSON.stringify(body) })
}
function deps(overrides: Partial<Parameters<typeof doctorEvidenceViewer>[1]> = {}) {
  return {
    authenticate: vi.fn(async () => true),
    resolvePath: vi.fn(async () => '00000000-0000-4000-8000-000000000009/opaque.pdf'),
    sign: vi.fn(async () => 'https://storage.invalid/signed-object'),
    confirmPath: vi.fn(async () => true),
    ...overrides,
  }
}

test('restricts evidence reads to the enabled Administration origin', async () => {
  const d = deps()
  const handler = doctorEvidenceViewer(config, d)
  expect((await handler(req({ verificationId, kind: 'licence' }, 'https://portal.invalid'))).status).toBe(403)
  expect((await doctorEvidenceViewer({ ...config, enabled: false }, d)(req({ verificationId, kind: 'licence' }))).status).toBe(403)
  expect(d.authenticate).not.toHaveBeenCalled()
})

test('validates request shape and evidence kind before authorization', async () => {
  const d = deps()
  const handler = doctorEvidenceViewer(config, d)
  expect((await handler(req({ verificationId, kind: 'licence', path: 'private/path' }))).status).toBe(400)
  expect((await handler(req({ verificationId, kind: 'patient-record' }))).status).toBe(400)
  expect(d.resolvePath).not.toHaveBeenCalled()
})

test('returns a short-lived URL only after the active main-admin RPC resolves one file', async () => {
  const d = deps()
  const response = await doctorEvidenceViewer(config, d)(req({ verificationId, kind: 'degree' }))
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ url: 'https://storage.invalid/signed-object', expiresInSeconds: 60 })
  expect(d.resolvePath).toHaveBeenCalledWith('admin-token', verificationId, 'degree')
  expect(d.sign).toHaveBeenCalledWith('00000000-0000-4000-8000-000000000009/opaque.pdf')
  expect(d.confirmPath).toHaveBeenCalledWith('admin-token', verificationId, 'degree', '00000000-0000-4000-8000-000000000009/opaque.pdf')
  expect(response.headers.get('cache-control')).toBe('no-store')
  expect(response.headers.get('referrer-policy')).toBe('no-referrer')
})

test('denies failed authentication and never signs an unauthorized path', async () => {
  const d = deps({ authenticate: vi.fn(async () => false) })
  expect((await doctorEvidenceViewer(config, d)(req({ verificationId, kind: 'photo' }))).status).toBe(401)
  expect(d.resolvePath).not.toHaveBeenCalled()
  const denied = deps({ resolvePath: vi.fn(async () => null) })
  expect((await doctorEvidenceViewer(config, denied)(req({ verificationId, kind: 'photo' }))).status).toBe(403)
  expect(denied.sign).not.toHaveBeenCalled()
})

test('does not release a signed URL when final Admin authorization or evidence identity changed', async () => {
  const denied = deps({ confirmPath: vi.fn(async () => false) })
  const response = await doctorEvidenceViewer(config, denied)(req({ verificationId, kind: 'licence' }))
  expect(response.status).toBe(403)
  expect(await response.json()).toEqual({ code: 'FORBIDDEN' })
  expect(denied.sign).toHaveBeenCalledOnce()
  expect(denied.confirmPath).toHaveBeenCalledOnce()

  const failed = deps({ confirmPath: vi.fn(async () => { throw new Error('authorization RPC unavailable') }) })
  const failedResponse = await doctorEvidenceViewer(config, failed)(req({ verificationId, kind: 'licence' }))
  expect(failedResponse.status).toBe(503)
  expect((await failedResponse.json()).code).toBe('VALIDATION_FAILED')
})
