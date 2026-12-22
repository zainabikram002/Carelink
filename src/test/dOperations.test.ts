import { expect, test, vi } from 'vitest'
import type { ModuleA } from '../contract/api'
import { adminOperations } from '../data/supabase/d-operations'
import type { GetClient } from '../data/supabase/client'

const id = '00000000-0000-4000-8000-000000000001'
const other = '00000000-0000-4000-8000-000000000002'
const org = {kind:'organization_status',organizationId:id,organizationType:'hospital',
  expectedStatus:'active',status:'suspended',reason:'Review'} as const
const setting = {kind:'platform_setting',key:'example-limit',expectedValue:5,value:6,reason:'Review'} as const
const close = {kind:'investigation_close',flagId:id,expectedResolvedAt:null,reason:'Review'} as const

function fixture(role='main_admin') {
  const getSession = vi.fn(async()=>({active:{userId:id,accountStatus:'active',role},expiresAt:new Date(Date.now()+60000).toISOString()}))
  const invoke = vi.fn().mockResolvedValue({data:{ok:true,operationId:other,result:{}},error:null})
  const rpc = vi.fn().mockResolvedValue({data:[{key:setting.key,label:'Example limit',unit:'minutes',min:1,max:9,value:5}]})
  const client = (()=>({rpc,functions:{invoke}})) as unknown as GetClient
  return {invoke,rpc,actions:adminOperations(client,{getSession} as unknown as ModuleA['auth'],id)}
}

test('only the Edge envelope receives the password, bound to exact operation and expected state',async()=>{
  const {invoke,rpc,actions} = fixture()
  await actions.organization!(org,'test-only')
  await actions.policy!.submit(setting,'test-only')
  await actions.investigation!.close(close,'test-only')
  expect(invoke.mock.calls).toEqual([org,setting,close].map(operation=>
    ['a-admin-action',{body:{operation,password:'test-only'}}]))
  expect(rpc.mock.calls).toEqual([['a_admin_get_operation_settings',{}]])
})

test('Hospital Admin cannot call privileged reads or writes',async()=>{
  const {invoke,rpc,actions} = fixture('hospital_admin')
  for(const attempt of [()=>actions.organization!(org,'test-only'),()=>actions.policy!.read(),
    ()=>actions.investigation!.history(id),()=>actions.investigation!.close(close,'test-only')])
    await expect(attempt()).rejects.toMatchObject({code:'FORBIDDEN'})
  expect(invoke).not.toHaveBeenCalled()
  expect(rpc).not.toHaveBeenCalled()
})

test('unknown, stale or out-of-range policy changes never reach confirmation',async()=>{
  const {actions,invoke}=fixture()
  for(const change of [{key:'other'},{expectedValue:4},{value:10},{value:5}])
    await expect(actions.policy!.submit({...setting,...change},'test-only')).rejects.toThrow()
  expect(invoke).not.toHaveBeenCalled()
})

test('rejects a history scope mismatch and any incomplete action receipt',async()=>{
  const {actions,invoke,rpc}=fixture()
  rpc.mockResolvedValueOnce({data:[{flagId:other,id,note:'Fixture',createdAt:'2026-12-01T00:00:00Z'}]})
  await expect(actions.investigation!.history(id)).rejects.toMatchObject({code:'FORBIDDEN'})
  expect(rpc).toHaveBeenCalledWith('a_admin_get_investigation',{flag_id:id})
  invoke.mockResolvedValueOnce({data:{ok:true}})
  await expect(actions.investigation!.close(close,'test-only')).rejects.toMatchObject({code:'REAUTH_REQUIRED'})
})
