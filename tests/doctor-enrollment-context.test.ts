import { expect, test, vi } from 'vitest'
import { doctorEnrollmentContext } from '../supabase/functions/a-doctor-enrollment-context/context'

const portal='https://portal.invalid'
const user={id:'00000000-0000-4000-8000-000000000001',email:'doctor@example.invalid',
  email_confirmed_at:'2026-12-22T00:00:00Z',phone:'+923001234567',phone_confirmed_at:'2026-12-22T00:00:00Z'}
function req(origin=portal){return new Request('https://edge.invalid',{method:'GET',headers:{origin,authorization:'Bearer verified'}})}
function deps(overrides:Partial<Parameters<typeof doctorEnrollmentContext>[1]>={}){
  return {authenticate:vi.fn(async()=>({user,sessionId:'00000000-0000-4000-8000-000000000002'})),
    listHospitals:vi.fn(async()=>[{id:'00000000-0000-4000-8000-000000000003',name:'City General'}]),...overrides}
}
test('returns only verified Auth identity, session context and active hospital directory',async()=>{
  const d=deps()
  const response=await doctorEnrollmentContext({portal,enabled:true,consentVersion:'doctor-verification-v7'},d)(req())
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({identity:{userId:user.id,loginId:'00000000-0000-4000-8000-000000000002',
    email:user.email,phone:user.phone},hospitals:[{id:'00000000-0000-4000-8000-000000000003',name:'City General'}],
    consentVersion:'doctor-verification-v7'})
  expect(response.headers.get('cache-control')).toBe('no-store')
})
test('refuses unconfirmed identities, malformed hospitals and non-Portal callers',async()=>{
  const unconfirmed=deps({authenticate:vi.fn(async()=>({user:{...user,phone_confirmed_at:null},sessionId:'00000000-0000-4000-8000-000000000002'}))})
  expect((await doctorEnrollmentContext({portal,enabled:true,consentVersion:'v1'},unconfirmed)(req())).status).toBe(403)
  const badDirectory=deps({listHospitals:vi.fn(async()=>[{id:'not-uuid',name:'City General'}])})
  expect((await doctorEnrollmentContext({portal,enabled:true,consentVersion:'v1'},badDirectory)(req())).status).toBe(503)
  const denied=deps()
  expect((await doctorEnrollmentContext({portal,enabled:true,consentVersion:'v1'},denied)(req('https://admin.invalid'))).status).toBe(403)
  expect(denied.authenticate).not.toHaveBeenCalled()
})
