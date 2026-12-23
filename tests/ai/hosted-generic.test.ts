import { describe, expect, it, vi } from 'vitest'
import { createHostedHandler, fixedSections, readHostedConfig, hostedDependencies } from '../../supabase/functions/b-ai-insights/hosted'
import { organizeHostedReferences } from '../../src/areas/ai-insights/hosted-client'
vi.mock('../../src/data',()=>({aiPresentationOrder:undefined}))
const origin='https://carelink-portal.example.invalid'
const config=readHostedConfig({CARELINK_AI_HOSTED_ENABLED:'true',CARELINK_PORTAL_ORIGIN:origin,GEMINI_API_KEY:'synthetic',GEMINI_MODEL:'gemini-test'})
const valid={version:3,task:'patient_lab_explanation'}
const access={userId:'synthetic',loginId:'00000000-0000-4000-8000-000000000101',role:'patient' as const,ctxType:null,ctxId:null,expiresAt:new Date(Date.now()+60000).toISOString()}
const sessionToken=`Bearer e30.${btoa(JSON.stringify({session_id:access.loginId})).replaceAll('+','-').replaceAll('/','_').replaceAll('=','')}.sig`
const deps=()=>({authorize:vi.fn(async()=>access),reserve:vi.fn(async()=>true),organize:vi.fn(async()=>({order:[3,2,1,0]}))})
const req=(body:unknown=valid,headers:Record<string,string>={},method='POST')=>new Request('https://example.invalid/functions/v1/b-ai-insights',{method,headers:{origin,authorization:sessionToken,'content-type':'application/json',...headers},...(method==='POST'?{body:JSON.stringify(body)}:{})})
describe('hosted generic AI order',()=>{
  it('is disabled by default and requires exact HTTPS origin and provider config',async()=>{
    const d=deps();expect((await createHostedHandler(readHostedConfig({}),d)(req())).status).toBe(503);expect(d.organize).not.toHaveBeenCalled()
    expect(()=>readHostedConfig({CARELINK_AI_HOSTED_ENABLED:'true',CARELINK_PORTAL_ORIGIN:'http://example.invalid'})).toThrow()
  })
  it('allows only the configured origin and correct method',async()=>{
    const d=deps(),h=createHostedHandler(config,d);expect((await h(req(valid,{origin:'https://wrong.invalid'}))).status).toBe(403);expect((await h(req(valid,{},'OPTIONS'))).status).toBe(204);expect((await h(req(valid,{},'GET'))).status).toBe(405);expect(d.organize).not.toHaveBeenCalled()
  })
  it('rejects missing bearer, raw record identifiers, labels, prompts, and oversized bodies',async()=>{
    const d=deps(),h=createHostedHandler(config,d);expect((await h(req(valid,{authorization:''}))).status).toBe(401)
    for(const value of [{...valid,recordId:'secret'},{...valid,sections:['hemoglobin']},{...valid,prompt:'secret'},{version:3,task:'x'.repeat(300)}])expect((await h(req(value))).status).toBe(400)
    expect(d.authorize).not.toHaveBeenCalled()
  })
  it('denies a wrong role before reserving or using the provider',async()=>{
    const d=deps(),h=createHostedHandler(config,d);expect((await h(req({version:3,task:'doctor_record_summary'}))).status).toBe(403);expect(d.reserve).not.toHaveBeenCalled();expect(d.organize).not.toHaveBeenCalled()
  })
  it('reserves durable budget before provider call; blocks exhausted budget',async()=>{
    const d=deps();d.reserve.mockResolvedValue(false);expect((await createHostedHandler(config,d)(req())).status).toBe(429);expect(d.organize).not.toHaveBeenCalled()
  })
  it('sends a fixed template, not case data, and rechecks access after provider',async()=>{
    const d=deps(),r=await createHostedHandler(config,d)(req());expect(r.status).toBe(200);expect(await r.json()).toEqual({...valid,order:[3,2,1,0],generatedBy:'gemini'});expect(d.authorize).toHaveBeenCalledTimes(2);expect(d.organize).toHaveBeenCalledWith({version:2,task:valid.task,sections:[...fixedSections.patient_lab_explanation]},expect.any(AbortSignal));expect(d.reserve.mock.invocationCallOrder[0]).toBeLessThan(d.organize.mock.invocationCallOrder[0]!)
  })
  it('does not return a result after account or workplace changes',async()=>{
    const d=deps();d.authorize.mockResolvedValueOnce(access).mockResolvedValueOnce({...access,userId:'different'});expect((await createHostedHandler(config,d)(req())).status).toBe(403)
  })
  it('returns only deterministic fallback on malformed provider response',async()=>{
    const d=deps();d.organize.mockResolvedValue({order:[1,1,1,1]});expect(await (await createHostedHandler(config,d)(req())).json()).toEqual({...valid,order:[0,1,2,3],generatedBy:'fallback'})
  })
  it('uses the caller JWT for session checks and a service-only key for live-session quota reservation',async()=>{
    const send=vi.fn(async(input:RequestInfo|URL)=>String(input).endsWith('/a_session_state')
      ? new Response(JSON.stringify({active:{userId:'x',role:'patient',accountStatus:'active',ctxId:null,ctxType:null},roles:['patient'],expiresAt:access.expiresAt}),{status:200})
      : new Response('true',{status:200}));
    const dep=hostedDependencies(config,'https://db.invalid','public-key','server-only-key',send as typeof fetch)
    const bound=await dep.authorize(sessionToken,'patient_lab_explanation');expect(bound).toMatchObject({userId:'x',loginId:access.loginId})
    expect(await dep.reserve(bound!,'patient_lab_explanation')).toBe(true)
    expect(send).toHaveBeenNthCalledWith(1,'https://db.invalid/rest/v1/rpc/a_session_state',expect.objectContaining({headers:expect.objectContaining({apikey:'public-key',Authorization:sessionToken})}))
    expect(send).toHaveBeenNthCalledWith(2,'https://db.invalid/rest/v1/rpc/b_ai_reserve_order',expect.objectContaining({headers:expect.objectContaining({apikey:'server-only-key',Authorization:'Bearer server-only-key'}),body:JSON.stringify({p_user_id:'x',p_login_id:access.loginId,p_task:'patient_lab_explanation'})}))
  })
  it('client sends only task and applies generic order to local facts, retaining duplicates',async()=>{
    const send=vi.fn(async()=>({...valid,order:[3,2,1,0],generatedBy:'gemini'}));const plan=await organizeHostedReferences('patient_lab_explanation',['hemoglobin','platelets','hemoglobin','white_blood_cells'],send);expect(send).toHaveBeenCalledWith('patient_lab_explanation');expect(plan.order).toEqual([1,3,0,2]);await expect(organizeHostedReferences('patient_lab_explanation',['arbitrary'],send)).rejects.toThrow();expect(send).toHaveBeenCalledTimes(1)
  })
})
