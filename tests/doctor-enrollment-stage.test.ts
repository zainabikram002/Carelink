import { expect, test, vi } from 'vitest'
import { stageEnrollment } from '../supabase/functions/a-doctor-enrollment/stage'

const config = { url: 'https://db.invalid', portal: 'https://portal.invalid', enabled: true,
  emailOnlyEnabled: true, publicKey: 'public-test', serviceKey: 'service-test', consentRevision: 'doctor-verification-v6' }
const owner = '00000000-0000-4000-8000-000000000001'
const enrollment = '00000000-0000-4000-8000-000000000002'
const user = { id: owner, email: 'doctor@carelink.invalid', email_confirmed_at: '2026-12-01T00:00:00Z',
  phone: null, phone_confirmed_at: null }
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01])
const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x01])

function form() {
  const body = new FormData()
  for (const [key, value] of Object.entries({ professionalNumber: 'PMDC/1234', professionalName: 'Dr Example',
    qualification: 'MBBS', specialty: 'General', yearsExperience: '4',
    expectedLoginId: owner, consentVersion: config.consentRevision, verificationConsent: 'true', workplace: 'independent', hospitalId: '', department: '' })) body.set(key, value)
  body.set('photo', new File([png], 'doctor.png', { type: 'image/png' }))
  body.set('licence', new File([pdf], 'licence.pdf', { type: 'application/pdf' }))
  body.set('degree', new File([pdf], 'degree.pdf', { type: 'application/pdf' }))
  return body
}

function request(body = form(), origin = config.portal) {
  return new Request(config.url, { method: 'POST', body,
    headers: { origin, authorization: 'Bearer header.' + btoa(JSON.stringify({session_id:owner})) + '.sig' } })
}

function fetchForStage(authUser = user) {
  const sent: { url: string; init?: RequestInit }[] = []
  const send = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    sent.push({ url, init })
    if (url.endsWith('/auth/v1/user')) return Response.json(authUser)
    if (url.endsWith('/a_reserve_doctor_evidence')) return Response.json(true)
    if (url.endsWith('/a-evidence-scan')) {
      const hash = await crypto.subtle.digest('SHA-256', init!.body as ArrayBuffer)
      return Response.json({ clean:true, sha256:Buffer.from(hash).toString('hex') })
    }
    if (url.includes('/storage/v1/object/')) return new Response('{}', { status: 200 })
    if (url.endsWith('/rest/v1/rpc/a_stage_doctor_enrollment')) return Response.json(enrollment)
    if (url.endsWith('/storage/v1/object/a-doctor-evidence')) return new Response('{}', { status: 200 })
    throw new Error('unexpected request')
  })
  return { send, sent }
}

test('requires enabled Portal origin and multipart input before network calls', async () => {
  const { send } = fetchForStage()
  const handler = stageEnrollment(config, send)
  expect((await handler(request(form(), 'https://admin.invalid'))).status).toBe(403)
  expect((await stageEnrollment({ ...config, enabled: false }, send)(request())).status).toBe(403)
  expect((await handler(new Request(config.url, { method: 'POST', headers: {
    origin: config.portal, authorization: 'Bearer header.' + btoa(JSON.stringify({session_id:owner})) + '.sig', 'content-type': 'application/json',
  }, body: '{}' }))).status).toBe(415)
  expect(send).not.toHaveBeenCalled()
})

test('rejects mismatched file signatures before auth or upload', async () => {
  const body = form()
  body.set('licence', new File([png], 'licence.pdf', { type: 'application/pdf' }))
  const { send } = fetchForStage()
  expect((await stageEnrollment(config, send)(request(body))).status).toBe(415)
  expect(send).not.toHaveBeenCalled()
})

test('rejects filenames whose suffix does not match the validated MIME type', async () => {
  const body = form()
  body.set('degree', new File([pdf], 'degree.png', { type: 'application/pdf' }))
  const { send } = fetchForStage()
  expect((await stageEnrollment(config, send)(request(body))).status).toBe(415)
  expect(send).not.toHaveBeenCalled()
})

test('requires the email-only gate and a confirmed email; phone is not sent or checked', async () => {
  const send = vi.fn().mockResolvedValue(Response.json({ ...user, email_confirmed_at: null }))
  const result = await stageEnrollment(config, send)(request())
  expect(result.status).toBe(403)
  expect(send).toHaveBeenCalledTimes(1)
  const disabled = fetchForStage()
  expect((await stageEnrollment({ ...config, emailOnlyEnabled: false }, disabled.send)(request())).status).toBe(403)
  expect(disabled.send).not.toHaveBeenCalled()
})

test('email-only gate stages confirmed-email applications without a phone', async () => {
  const applicant = { ...user, phone: null, phone_confirmed_at: null }
  const { send, sent } = fetchForStage(applicant)
  const response = await stageEnrollment({ ...config, emailOnlyEnabled: true }, send)(request())
  expect(response.status).toBe(201)
  const rpc = JSON.parse(String(sent.find(x => x.url.endsWith('/rest/v1/rpc/a_stage_doctor_enrollment'))?.init?.body))
  expect(rpc.verified_phone).toBeNull()
  const denied = fetchForStage(applicant)
  expect((await stageEnrollment({ ...config, emailOnlyEnabled: false }, denied.send)(request())).status).toBe(403)
  expect(denied.sent.some(x => x.url.includes('/storage/v1/object/'))).toBe(false)
})

test('uploads opaque private paths and stages only server-derived owner data', async () => {
  const { send, sent } = fetchForStage()
  const response = await stageEnrollment(config, send)(request())
  expect(response.status).toBe(201)
  expect(await response.json()).toEqual({ enrollmentId: enrollment })
  expect(sent).toHaveLength(9)
  const uploadPaths = sent.slice(5, 8).map(x => new URL(x.url).pathname)
  expect(uploadPaths.every(path => path.startsWith(`/storage/v1/object/a-doctor-evidence/${owner}/`))).toBe(true)
  const rpc = JSON.parse(String(sent[8]?.init?.body))
  expect(rpc.owner_id).toBe(owner)
  expect(rpc.verified_email).toBe(user.email)
  expect(rpc.verified_phone).toBeNull()
  expect(rpc.consent_revision).toBe(config.consentRevision)
  expect(rpc.details.verificationConsent).toBe(true)
  expect(rpc.password).toBeUndefined()
  expect(JSON.stringify(rpc)).toContain('PMDC/1234')
  expect(rpc.identity_number).toBeUndefined()
  expect([rpc.licence_key, rpc.degree_key, rpc.photo_key].every((path: string) =>
    new RegExp(`^${owner}/[0-9a-f-]{36}\\.(pdf|jpg|png)$`).test(path))).toBe(true)
})

test('removes all already-uploaded objects when the trusted staging transaction fails', async () => {
  const sent: { url: string; init?: RequestInit }[] = []
  const send = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    sent.push({ url, init })
    if (url.endsWith('/auth/v1/user')) return Response.json(user)
    if (url.endsWith('/a_reserve_doctor_evidence')) return Response.json(true)
    if (url.endsWith('/a-evidence-scan')) {
      const hash = await crypto.subtle.digest('SHA-256', init!.body as ArrayBuffer)
      return Response.json({ clean:true, sha256:Buffer.from(hash).toString('hex') })
    }
    if (url.endsWith('/storage/v1/object/a-doctor-evidence')) return new Response('{}', { status: 200 })
    if (url.includes('/storage/v1/object/')) return new Response('{}', { status: 200 })
    if (url.endsWith('/rest/v1/rpc/a_stage_doctor_enrollment')) return new Response('{}', { status: 409 })
    throw new Error('unexpected request')
  })
  const response = await stageEnrollment(config, send)(request())
  expect(response.status).toBe(409)
  const cleanup = sent.find(item => item.init?.method === 'DELETE')
  expect(JSON.parse(String(cleanup?.init?.body)).prefixes).toHaveLength(3)
})

test('rejects duplicate multipart fields and incomplete hospital requests', async () => {
  const duplicate = form()
  duplicate.append('phone', '+923001234567')
  const { send } = fetchForStage()
  expect((await stageEnrollment(config, send)(request(duplicate))).status).toBe(400)
  const hospital = form()
  hospital.set('workplace', 'hospital')
  expect((await stageEnrollment(config, send)(request(hospital))).status).toBe(400)
  expect(send).not.toHaveBeenCalled()
})

test('blocks stale consent, replaced login, throttling and unverified files before Storage',async()=>{
  for (const [field,status] of [['consentVersion',400],['expectedLoginId',401]] as const) {
    const body=form()
    body.set(field,'stale')
    const {send}=fetchForStage()
    expect((await stageEnrollment(config,send)(request(body))).status).toBe(status)
    expect(send).toHaveBeenCalledTimes(field==='expectedLoginId'?1:0)
  }
  for (const permitted of [false,true]) {
    const send=vi.fn().mockResolvedValueOnce(Response.json(user))
      .mockResolvedValueOnce(Response.json(permitted))
      .mockResolvedValueOnce(Response.json({clean:true,sha256:'wrong'}))
    expect((await stageEnrollment(config,send)(request())).status).toBe(permitted?503:429)
    expect(send).toHaveBeenCalledTimes(permitted?3:2)
  }
})
