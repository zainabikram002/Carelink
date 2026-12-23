import { createHmac } from 'node:crypto'
import { expect, test, vi } from 'vitest'
import { normalizePatientIdentity, patientEnrollment } from '../supabase/functions/a-patient-enrollment/enroll'

const portal = 'https://portal.invalid'
const user = { id:'00000000-0000-4000-8000-000000000001', email:'amina@example.invalid',
  email_confirmed_at:'2026-12-22T00:00:00Z', phone:'+923001234567',
  phone_confirmed_at:'2026-12-22T00:00:00Z' }
const versions = { terms:'terms-2026-12', privacy:'privacy-2026-12', emergency:'emergency-2026-12' }
const input = { fullName:'Amina Yusuf', dateOfBirth:'1998-04-12', gender:'Female', identityType:'cnic',
  identityNumber:'12345-1234567-1', phone:user.phone, address:'Fictional address',
  emergencyContact:{name:'Amina Contact',relation:'Sibling',phone:'+923009876543'},
  consents:{terms:true,privacy:true,emergency:true}, consentVersions:versions }
const idempotencyKey='00000000-0000-4000-8000-000000000099'
function request(body:unknown=input, origin=portal, key=idempotencyKey, token='verified') {
  return new Request('https://edge.invalid',{method:'POST',headers:{origin,authorization:`Bearer ${token}`,
    'content-type':'application/json','idempotency-key':key},body:JSON.stringify(body)})
}
function deps(overrides:Partial<Parameters<typeof patientEnrollment>[1]>={}) {
  return { authenticate:vi.fn(async()=>user), policyVersions:vi.fn(async()=>versions),
    checkRate:vi.fn(async()=>true), register:vi.fn(async()=>({patientId:'00000000-0000-4000-8000-000000000002',carelinkId:'CL-TEST-42'})),
    ...overrides }
}

test('normalizes only supported adult identity formats',()=>{
  expect(normalizePatientIdentity('cnic','12345-1234567-1')).toBe('1234512345671')
  expect(normalizePatientIdentity('cnic','12345x1234567-1')).toBeNull()
  expect(normalizePatientIdentity('passport',' ab-123 456 ')).toBe('AB123456')
  expect(normalizePatientIdentity('b_form','123456')).toBeNull()
})

test('derives confirmed owner/email/phone, versions, hashes and returns only registration IDs',async()=>{
  const d=deps()
  const response=await patientEnrollment({portal,enabled:true,hmacKey:'test-only-secret'},d)(request())
  expect(response.status).toBe(201)
  const responseBody=await response.json()
  expect(responseBody).toEqual({patientId:'00000000-0000-4000-8000-000000000002',carelinkId:'CL-TEST-42'})
  expect(d.checkRate).toHaveBeenCalledWith(user.id,idempotencyKey)
  const call=vi.mocked(d.register).mock.calls[0]![0]
  expect(call.ownerId).toBe(user.id)
  expect(call.requestId).toBe(idempotencyKey)
  expect(call.registration.email).toBe(user.email)
  expect(call.registration.phone).toBe(user.phone)
  expect(call.registration).not.toHaveProperty('identityNumber')
  expect(call.registration).not.toHaveProperty('password')
  expect(call.registration).not.toHaveProperty('consents')
  expect(call.consentVersions).toEqual(versions)
  expect(call.identityHash).toHaveLength(32)
  expect(call.requestFingerprint).toHaveLength(32)
  expect(JSON.stringify(responseBody)).not.toContain(input.identityNumber)
  expect(response.headers.get('cache-control')).toBe('no-store')
})

test('fails closed for unconfirmed Auth, mismatched phone, minor and missing policy',async()=>{
  const unconfirmed=deps({authenticate:vi.fn(async()=>({...user,phone_confirmed_at:null}))})
  expect((await patientEnrollment({portal,enabled:true,hmacKey:'secret'},unconfirmed)(request())).status).toBe(403)
  const mismatch=deps({authenticate:vi.fn(async()=>({...user,phone:'+923001111111'}))})
  expect((await patientEnrollment({portal,enabled:true,hmacKey:'secret'},mismatch)(request())).status).toBe(403)
  const minor=deps({policyVersions:vi.fn(async()=>{throw new Error('ADULT_ENROLLMENT_REQUIRED')})})
  expect((await patientEnrollment({portal,enabled:true,hmacKey:'secret'},minor)(request())).status).toBe(400)
  const noPolicy=deps({policyVersions:vi.fn(async()=>null)})
  expect((await patientEnrollment({portal,enabled:true,hmacKey:'secret'},noPolicy)(request())).status).toBe(503)
})

test('rejects non-consent, unknown fields, bad idempotency and duplicate disclosure',async()=>{
  const badConsent={...input,consents:{...input.consents,privacy:false}}
  expect((await patientEnrollment({portal,enabled:true,hmacKey:'secret'},deps())(request(badConsent))).status).toBe(400)
  expect((await patientEnrollment({portal,enabled:true,hmacKey:'secret'},deps())(request({...input,ownerId:user.id}))).status).toBe(400)
  expect((await patientEnrollment({portal,enabled:true,hmacKey:'secret'},deps())(request(input,portal,'bad'))).status).toBe(400)
  const duplicate=deps({register:vi.fn(async()=>({code:'REGISTRATION_UNAVAILABLE'}))})
  const response=await patientEnrollment({portal,enabled:true,hmacKey:'secret'},duplicate)(request())
  expect(response.status).toBe(409)
  expect(await response.json()).toEqual({code:'REGISTRATION_UNAVAILABLE'})
})

test('keeps the live route disabled and rejects other site origins before Auth calls',async()=>{
  const d=deps()
  expect((await patientEnrollment({portal,enabled:false,hmacKey:'secret'},d)(request())).status).toBe(403)
  expect((await patientEnrollment({portal,enabled:true,hmacKey:'secret'},d)(request(input,'https://admin.invalid'))).status).toBe(403)
  expect(d.authenticate).not.toHaveBeenCalled()
})

test('fingerprints exactly the eight registration fields, identity hash and ordered policy snapshot',async()=>{
  const d=deps({policyVersions:async()=>({emergency:versions.emergency,terms:versions.terms,privacy:versions.privacy})})
  const sign=(value:string)=>createHmac('sha256','fixture').update(value).digest('hex')
  await patientEnrollment({portal,enabled:true,hmacKey:'fixture'},d)(request())
  const call=vi.mocked(d.register).mock.calls[0]![0]
  const expected=sign(JSON.stringify({
    identityHash:sign('carelink:patient-identity:v1:cnic:1234512345671'),
    registration:{fullName:input.fullName,dateOfBirth:input.dateOfBirth,gender:'female',
      identityType:'cnic',phone:user.phone,email:user.email,address:input.address,
      emergencyContact:input.emergencyContact},
    consentVersions:versions,
  }))
  expect(Buffer.from(call.requestFingerprint).toString('hex')).toBe(expected)
})

test.each(['terms','privacy','emergency'] as const)('rejects stale %s before registration',async key=>{
  const d=deps()
  const submit=patientEnrollment({portal,enabled:true,hmacKey:'fixture'},d)
  const response=await submit(request({...input,consentVersions:{...versions,[key]:versions[key]+' '}}))
  expect(response.status).toBe(409)
  expect(await response.json()).toEqual({code:'CONSENT_POLICY_CHANGED'})
  expect(d.checkRate).toHaveBeenCalledWith(user.id,idempotencyKey)
  expect(d.policyVersions).toHaveBeenCalledWith(input.dateOfBirth)
  expect(d.register).not.toHaveBeenCalled()
})

test('fails closed on missing, malformed or extended consent snapshots',async()=>{
  const d=deps()
  const submit=patientEnrollment({portal,enabled:true,hmacKey:'fixture'},d)
  for(const consentVersions of [undefined,null,[],{terms:'v1'}, {...versions,other:'v1'},
    {...versions,terms:1},{...versions,privacy:' '},{...versions,emergency:'x'.repeat(65)}]){
    const response=await submit(request({...input,consentVersions}))
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({code:'VALIDATION_FAILED'})
  }
  expect(d.register).not.toHaveBeenCalled()
})

test('rejects non-string identity types and throttled calls before registration',async()=>{
  const d=deps({checkRate:async()=>false})
  const submit=patientEnrollment({portal,enabled:true,hmacKey:'fixture'},d)
  expect((await submit(request({...input,identityType:['cnic']}))).status).toBe(400)
  expect((await submit(request())).status).toBe(429)
  expect(d.register).not.toHaveBeenCalled()
})
