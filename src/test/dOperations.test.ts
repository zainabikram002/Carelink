import { reviewedPolicies } from '../data/d-publication'
import { expect, test, vi } from 'vitest'
import type { ModuleA } from '../contract/api'
import { adminOperations } from '../data/supabase/d-operations'
import type { GetClient } from '../data/supabase/client'

const id = '00000000-0000-4000-8000-000000000001'
const other = '00000000-0000-4000-8000-000000000002'
const org = {kind:'organization_status',organizationId:id,organizationType:'hospital',
  expectedStatus:'active',status:'suspended',reason:'Review complete'} as const
const close = {kind:'investigation_close',flagId:id,expectedResolvedAt:null,reason:'Review complete'} as const

function fixture(role='main_admin') {
  const getSession = vi.fn(async()=>({active:{userId:id,accountStatus:'active',role},expiresAt:new Date(Date.now()+60000).toISOString()}))
  const invoke = vi.fn()
  const rpc = vi.fn().mockResolvedValue({data:{operationId:other,expiresAt:new Date(Date.now()+300000).toISOString()}})
  const client = (()=>({rpc,functions:{invoke},auth:{getSession:async()=>({data:{session:{user:{email:'admin@example.invalid'}}}})}})) as unknown as GetClient
  const reply = (result:unknown,operationId=other)=>invoke.mockResolvedValueOnce({
    data:{confirmed:true,result:{ok:true,operationId,result}},
  })
  return {invoke,rpc,reply,getSession,actions:adminOperations(client,{getSession} as unknown as ModuleA['auth'],id)}
}

test.each(['hospital','laboratory'] as const)('binds %s transition to a prepared challenge without sending password to SQL',async organizationType=>{
  const {invoke,rpc,reply,actions} = fixture()
  reply({organizationType,organizationId:id,status:'suspended'})
  await actions.organization!({...org,organizationType},'test-only')
  expect(rpc).toHaveBeenCalledWith('a_prepare_admin_operation',{p_operation:{...org,organizationType}})
  expect(invoke).toHaveBeenCalledWith('a-login-guard',{body:{site:'admin',role:'main_admin',email:'admin@example.invalid',password:'test-only',confirmAdminOperation:other}})
})
test('rejects wrong role, stale state, expired challenge and role replacement before confirmation',async()=>{
  const bad = fixture('hospital_admin')
  await expect(bad.actions.organization!(org,'x')).rejects.toThrow()
  expect(bad.rpc).not.toHaveBeenCalled()
  const {rpc,invoke,actions,getSession} = fixture()
  rpc.mockResolvedValueOnce({error:{message:'INVALID_TRANSITION'}})
    .mockResolvedValueOnce({data:{operationId:other,expiresAt:'2000-01-01T00:00:00Z'}})
  for(let i=0;i<2;i++) await expect(actions.organization!(org,'x')).rejects.toThrow()
  getSession.mockResolvedValueOnce(await getSession()).mockResolvedValueOnce(await fixture('hospital_admin').getSession())
  await expect(actions.organization!(org,'x')).rejects.toThrow()
  expect(invoke).not.toHaveBeenCalled()
})
test('requires exact target, transition and challenge in the receipt',async()=>{
  const {reply,actions}=fixture()
  const result={organizationType:'hospital',organizationId:id,status:'suspended'}
  reply(result,id)
  reply({...result,organizationId:other})
  reply({...result,status:'active'})
  reply({})
  for(let i=0;i<4;i++) await expect(actions.organization!(org,'x')).rejects.toThrow()
})
test('investigation strips unrelated fields and requires exact case and closure receipt',async()=>{
  const {rpc,reply,actions,invoke}=fixture()
  const createdAt='2026-12-22T00:00:00Z'
  const note={id:other,createdAt,note:'Reviewed'}
  const data={id,resolvedAt:null,notes:[{...note,authorUserId:id}],entityId:other}
  rpc.mockResolvedValueOnce({data}).mockResolvedValueOnce({data:{...data,id:other}})
  const flags=actions.investigation!
  expect(await flags.history(id)).toEqual({id,resolvedAt:null,notes:[note]})
  expect(rpc).toHaveBeenCalledWith('a_admin_get_investigation',{p_flag_id:id})
  await expect(flags.history(id)).rejects.toThrow()
  reply({flagId:id,resolved:true})
  reply({flagId:other,resolved:true})
  invoke.mockResolvedValueOnce({data:{code:'REAUTH_REQUIRED'}})
  await flags.close(close,'x')
  for(let i=0;i<2;i++) await expect(flags.close(close,'x')).rejects.toThrow()
})
test('policy projection accepts only valid enrollment metadata',async()=>{
  const {rpc,actions}=fixture()
  const row={policyType:'privacy',version:'6',createdAt:'2026-12-22T00:00:00Z',contentSha256:'a'.repeat(64)}
  rpc.mockResolvedValueOnce({data:[row]}).mockResolvedValueOnce({data:[{...row,contentSha256:'bad'}]})
  expect(await actions.policy!.read()).toEqual([row])
  expect(rpc).toHaveBeenCalledWith('a_admin_get_operation_policies',{})
  await expect(actions.policy!.read()).rejects.toThrow()
})

test.each(['hospital','laboratory'] as const)('requires an active receipt for %s reactivation',async organizationType=>{
  const {actions,reply,rpc}=fixture()
  const operation={...org,organizationType,expectedStatus:'suspended',status:'active'} as const
  reply({organizationType,organizationId:id,status:'suspended'})
  await expect(actions.organization!(operation,'test-only')).rejects.toMatchObject({code:'REAUTH_REQUIRED'})
  reply({organizationType,organizationId:id,status:'active'})
  await actions.organization!(operation,'test-only')
  expect(rpc).toHaveBeenLastCalledWith('a_prepare_admin_operation',{p_operation:operation})
})
test('unsupported numeric settings never prepare a challenge',async()=>{
  const {actions,rpc,invoke}=fixture()
  const input={kind:'platform_setting',key:'login_attempts',expectedValue:5,value:4,reason:'Fictional change'}
  await expect(actions.organization!(input as never,'test-only')).rejects.toMatchObject({code:'VALIDATION_FAILED'})
  expect(rpc).not.toHaveBeenCalled()
  expect(invoke).not.toHaveBeenCalled()
})


test('publishes each reviewed operation in order with a new guard call and exact readback',async()=>{
  const {actions,rpc,reply,invoke}=fixture()
  const rows = []
  const challenge = {operationId:other,expiresAt:new Date(Date.now()+60000).toISOString()}
  for(const {operation} of await reviewedPolicies()){
    const {policyType,version,contentSha256}=operation
    rpc.mockResolvedValueOnce({data:[...rows]}).mockResolvedValueOnce({data:challenge})
    rows.push({policyType,version,contentSha256,createdAt:new Date().toISOString()})
    rpc.mockResolvedValueOnce({data:[...rows]})
    reply({policyType,version})
    expect(await actions.policy!.publish!(policyType,'fictional-only')).toEqual(rows)
    expect(rpc).toHaveBeenNthCalledWith(rows.length*3-1,'a_prepare_admin_operation',{p_operation:operation})
    expect(rpc).toHaveBeenLastCalledWith('a_admin_get_operation_policies',{})
    expect(invoke).toHaveBeenCalledTimes(rows.length)
  }
  expect(JSON.stringify(rpc.mock.calls)).not.toContain('fictional-only')
})

test('blocks hospital roles, empty passwords, reordered, duplicate and conflicting policies',async()=>{
  const blocked=fixture('hospital_admin')
  await expect(blocked.actions.policy!.publish!('terms','x')).rejects.toThrow()
  expect(blocked.rpc).not.toHaveBeenCalled()
  const {actions,rpc,invoke}=fixture()
  const publish=actions.policy!.publish!
  await expect(publish('terms','')).rejects.toThrow()
  expect(rpc).not.toHaveBeenCalled()
  const {operation}= (await reviewedPolicies())[0]!
  const {policyType,version,contentSha256}=operation
  const row={policyType,version,contentSha256,createdAt:new Date().toISOString()}
  rpc.mockResolvedValueOnce({data:[]}).mockResolvedValueOnce({data:[row]})
    .mockResolvedValueOnce({data:[{...row,contentSha256:'0'.repeat(64)}]})
  for(const type of ['privacy','terms','privacy'] as const)
    await expect(publish(type,'x')).rejects.toThrow()
  expect(rpc).toHaveBeenCalledTimes(3)
  expect(invoke).not.toHaveBeenCalled()
})

test('fails closed on wrong policy receipt or mismatched digest after confirmation',async()=>{
  const {actions,rpc,reply}=fixture()
  const result={policyType:'terms',version:'demo-terms-v2'}
  for(const wrong of [true,false]){
    rpc.mockResolvedValueOnce({data:[]})
      .mockResolvedValueOnce({data:{operationId:other,expiresAt:new Date(Date.now()+60000).toISOString()}})
    reply(wrong?{...result,version:'wrong'}:result)
    if(!wrong) rpc.mockResolvedValueOnce({data:[{...result,createdAt:new Date().toISOString(),contentSha256:'b'.repeat(64)}]})
    await expect(actions.policy!.publish!('terms','test-only')).rejects.toThrow()
  }
})
