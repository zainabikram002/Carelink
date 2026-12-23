import { expect, it, vi } from 'vitest'
import type { GetClient } from '../src/data/supabase/client'
import { patientContinuation, type AdultPatientEnrollment } from '../src/data/supabase/a-patient-continuation'
import { hospitalEmergencies } from '../src/data/supabase/a-hospital-emergencies'
import { supabaseA } from '../src/data/supabase/a'

const id = '11111111-1111-4111-8111-111111111111'
const other = '22222222-2222-4222-8222-222222222222'
const phone = '+923000000042'
const input: AdultPatientEnrollment = {
  fullName: 'Example Patient', phone, identityType:'passport', identityNumber:'TEST1234',
  address:'Demo Avenue', gender:'female', dateOfBirth:'1990-01-01',
  emergencyContact:{ name:'Example Contact', phone, relation:'Friend' },
  consents:{ terms:true, privacy:true, emergency:true },
  consentVersions:{ terms:'demo-terms-v2', privacy:'demo-privacy-v3', emergency:'demo-emergency-v1' },
}
it('uses the confirmed caller and same retry key, omitting extra fields',async()=>{
  const invoke = vi.fn().mockResolvedValueOnce({error:{context:Response.json({code:'IDEMPOTENCY_CONFLICT'})}})
    .mockResolvedValue({data:{patientId:id,carelinkId:'CL-DEMO-0042'}})
  const user = { id:other, phone, phone_confirmed_at:'confirmed',email_confirmed_at:'confirmed',email:'demo@example.invalid' }
  const get = (()=>({auth:{getUser:async()=>({data:{user}})},functions:{invoke}})) as unknown as GetClient
  const submit=patientContinuation(get,'portal',other)
  const extra={...input,password:'never',ownerId:other,consents:{...input.consents,version:'never'}}
  expect(await submit(id,extra)).toEqual({code:'IDEMPOTENCY_CONFLICT'})
  expect(await submit(id,extra)).toEqual({patientId:id,carelinkId:'CL-DEMO-0042'})
  for(const call of invoke.mock.calls) expect(call).toEqual(['a-patient-enrollment',{
    method:'POST',headers:{'Idempotency-Key':id},body:input,
  }])
  user.phone_confirmed_at=''
  expect(await submit(id,input)).toEqual({code:'REGISTRATION_NOT_CONFIRMED'})
  await patientContinuation(get,'admin')(id,input)
  expect(invoke).toHaveBeenCalledTimes(2)
})
it('checks the hospital feed context and rejects extra payload fields',async()=>{
  const page={hospitalId:id,updates:[{id:other,type:'emergency.open',createdAt:new Date().toISOString(),read:false}],hasMore:false}
  const rpc=vi.fn().mockResolvedValue({data:page})
  const get=(()=>({rpc})) as unknown as GetClient
  const scope={userId:other,hospitalId:id}
  const session={active:{role:'hospital_admin',ctxType:'hospital',ctxId:id,userId:other,accountStatus:'active'},
    expiresAt:new Date(Date.now()+60000).toISOString()}
  const getSession=vi.fn().mockResolvedValue(session)
  const auth={ getSession } as unknown as Parameters<typeof hospitalEmergencies>[2]
  const feed=hospitalEmergencies(get,'admin',auth)
  await expect(hospitalEmergencies(get,'portal',auth).list(scope)).rejects.toThrow()
  expect(rpc).not.toHaveBeenCalled()
  expect(await feed.list(scope)).toEqual(page)
  await expect(feed.list({...scope,hospitalId:other})).rejects.toThrow()
  getSession.mockResolvedValueOnce(session).mockResolvedValueOnce({...session,active:{...session.active,ctxId:other}})
  await expect(feed.list(scope)).rejects.toThrow()
  rpc.mockResolvedValueOnce({data:{...page,patientRef:id}})
  await expect(feed.list(scope)).rejects.toThrow()
  rpc.mockResolvedValueOnce({data:true})
  expect(await feed.markRead(scope,other)).toBe(true)
  expect(rpc).toHaveBeenLastCalledWith('a_mark_hospital_emergency_update_read',{p_id:other})
})
it('requires full phone and binds active recovery to session, workplace and expiry',async()=>{
  const rpc=vi.fn().mockResolvedValueOnce({data:{patientRef:id,maskedRef:'Match ...1111'}})
  const api=supabaseA((()=>({rpc})) as unknown as GetClient,'portal').emergency
  await expect(api.matchCareLinkId('CL-DEMO-0042','0042')).rejects.toThrow()
  expect(rpc).not.toHaveBeenCalled()
  await api.matchCareLinkId('CL-DEMO-0042',phone)
  expect(rpc).toHaveBeenCalledWith('a_match_emergency_identity',{p_carelink_id:'CL-DEMO-0042',p_confirmed_phone:phone})
  const active={sessionId:id,eventId:id,workplaceId:other,status:'active',patientRef:other,expiresAt:new Date(Date.now()+60000).toISOString()}
  rpc.mockResolvedValue({data:active})
  expect(await api.recover(id,other)).toEqual(active)
  await expect(api.recover(id,id)).rejects.toThrow()
  await expect(api.recover(other,other)).rejects.toThrow()
  rpc.mockResolvedValue({data:{...active,expiresAt:'2000-01-01T00:00:00Z'}})
  await expect(api.recover(id,other)).rejects.toThrow()
  rpc.mockResolvedValue({data:{...active,status:'closed'}})
  await expect(api.recover(id,other)).rejects.toThrow()
})
