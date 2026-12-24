import { stageEnrollment } from '../functions/a-doctor-enrollment/stage.ts'

function assertEqual(actual: unknown, expected: unknown) {
  if (actual !== expected) throw new Error(`Expected ${String(expected)}, received ${String(actual)}`)
}

const config = {
  url:'https://db.invalid', portal:'https://portal.invalid', enabled:true,
  publicKey:'public-test', serviceKey:'service-test', consentRevision:'doctor-verification-v6',
}
const owner = '00000000-0000-4000-8000-000000000001'
const user = { id:owner, email:'doctor@carelink.invalid', email_confirmed_at:'2026-12-01T00:00:00Z',
  phone:'+923001234567', phone_confirmed_at:'2026-12-01T00:00:00Z' }
const png = new Uint8Array([137,80,78,71,13,10,26,10,1])
const pdf = new Uint8Array([37,80,68,70,45,1])

function request() {
  const body = new FormData()
  const fields: Record<string, string> = {
    professionalNumber:'PMDC/1234', professionalName:'Synthetic Doctor', phone:user.phone,
    qualification:'Synthetic degree', specialty:'Synthetic specialty', yearsExperience:'1',
    expectedLoginId:owner, consentVersion:config.consentRevision, verificationConsent:'true',
    workplace:'independent', hospitalId:'', department:'',
  }
  for (const [key, value] of Object.entries(fields)) body.set(key, value)
  body.set('photo', new File([png], 'doctor.png', {type:'image/png'}))
  body.set('licence', new File([pdf], 'licence.pdf', {type:'application/pdf'}))
  body.set('degree', new File([pdf], 'degree.pdf', {type:'application/pdf'}))
  const jwt = 'header.' + btoa(JSON.stringify({session_id:owner})) + '.signature'
  return new Request(config.url, { method:'POST', body, headers:{
    origin:config.portal, authorization:'Bearer '+jwt,
  } })
}

Deno.test('failed scan returns unavailable before any evidence Storage write or enrollment stage RPC', async()=>{
  const calls: string[] = []
  const send = async (input: RequestInfo | URL) => {
    const url = String(input)
    calls.push(url)
    if (url.endsWith('/auth/v1/user')) return Response.json(user)
    if (url.endsWith('/a_reserve_doctor_evidence')) return Response.json(true)
    if (url.endsWith('/a-evidence-scan')) return new Response(null, {status:422})
    throw new Error('Unexpected request after failed scan: ' + url)
  }
  const response = await stageEnrollment(config, send)(request())
  assertEqual(response.status, 503)
  assertEqual((await response.json()).code, 'EVIDENCE_UNAVAILABLE')
  assertEqual(calls.some(url => url.includes('/storage/v1/object/')), false)
  assertEqual(calls.some(url => url.endsWith('/a_stage_doctor_enrollment')), false)
})
