import { describe, expect, it, vi } from 'vitest'
import { createGeminiProvider, createHandler, isLocalSupabase, parsePlanInput, readConfig, type PlanInput } from '../../supabase/functions/b-ai-insights/core'
import { organizeReferences, labSection } from '../../src/areas/ai-insights/client'
import { organizePatientInsight } from '../../src/areas/patient/ai/organization'
import { buildPatientInsight } from '../../src/areas/patient/ai/insights'
import type { MedicalRecord } from '../../src/contract/types'
import { aiDemoLabResults } from '../../src/data/ai-demo-fixtures'
import { demoLabFacts } from '../../src/areas/ai-insights/lab-bridge'
import { compareLaboratoryResult } from '../../src/areas/patient/ai/lab'
import { doctorTransport } from '../../src/areas/doctor/ai-transport'
import { generateCheckedDoctorOverview } from '../../src/areas/doctor/ai-summary'
import { explainAuthorizedReport, readCheckedLabExplanation } from '../../src/areas/doctor/lab-explanation'
import type { CareRoute, RecordDetail, SharedRecord } from '../../src/areas/doctor/clinical'

const url='http://127.0.0.1:8787/ai-insights'
const origin='http://127.0.0.1:5175'
const config={enabled:true,provider:'mock' as const}
const opts={method:'POST',headers:{'Content-Type':'application/json',origin}}
const request=(body:unknown,requestOrigin=origin)=>new Request(url,{...opts,headers:{...opts.headers,origin:requestOrigin},body:JSON.stringify(body)})
const example:PlanInput={version:2,task:'patient_lab_explanation',sections:['hemoglobin','white_blood_cells','platelets']}
const providerConfig={enabled:true,provider:'gemini' as const,apiKey:'fictional-test-key',model:'gemini-test'}
const fixtureTime=Date.parse('2026-12-21T12:00:00Z')
const route:CareRoute={id:'s1',patientId:'fictional-patient',workplaceId:'w1',label:'Fictional',maskedRef:'demo',visit:'appointment',accessType:'appointment',active:true,expiresAt:new Date(fixtureTime+60_000).toISOString()}
const record:SharedRecord={id:'r1',patientId:route.patientId,sessionId:route.id,title:'Fictional CBC',date:new Date(fixtureTime).toISOString(),kind:'lab',source:'lab_submitted',visibility:'shared',status:'active'}
const detail:RecordDetail={record,facts:demoLabFacts(aiDemoLabResults)}
const base=({id:'mock-record',patientId:'mock-patient',title:'Fictional',provider:'Fictional lab',eventDate:new Date(fixtureTime).toISOString(),status:'active',recordSource:'lab_submitted',recordType:'lab',reviewStatus:'unreviewed',payload:{results:aiDemoLabResults}} as unknown) as MedicalRecord
const adapter=(handler:ReturnType<typeof createHandler>)=>((input:RequestInfo|URL,init?:RequestInit)=>handler(new Request(input,{...init,headers:{...Object.fromEntries(new Headers(init?.headers)),origin}}))) as typeof fetch

describe('local shared reference gateway',()=>{
  it('disabled by default; hosted Supabase is never eligible',()=>{
    expect(readConfig({}).enabled).toBe(false)
    expect(isLocalSupabase({SUPABASE_URL:'https://example.supabase.co'})).toBe(false)
    expect(isLocalSupabase({SUPABASE_URL:'http://kong:8000',DENO_DEPLOYMENT_ID:'hosted'})).toBe(false)
    expect(isLocalSupabase({SUPABASE_URL:'http://kong:8000'})).toBe(true)
  })
  it('requires explicit provider config and rejects nonlocal callers',async()=>{
    expect(()=>readConfig({CARELINK_AI_LOCAL_DEMO:'true',CARELINK_AI_PROVIDER:'gemini'})).toThrow()
    const run=createHandler(config)
    expect((await run(request(example,'https://example.org'))).status).toBe(403)
    expect((await createHandler({enabled:false,provider:'mock'})(request(example))).status).toBe(503)
  })
  it('rejects identifiers, record text, extra properties, other tasks and arbitrary labels',async()=>{
    const generate=vi.fn(async()=>({order:[0,1,2]}))
    const run=createHandler(config,generate)
    for(const bad of [{...example,patientId:'fake'},{...example,sourceFacts:[{text:'private'}]},{...example,sections:['fake patient record']},{...example,task:'diagnose'},{...example,sections:Array(101).fill('hemoglobin')}]) {
      expect(parsePlanInput(bad)).toBeNull()
      expect((await run(request(bad))).status).toBe(400)
    }
    expect(generate).not.toHaveBeenCalled()
  })
  it('all five tasks use the same endpoint and retain all reference indices',async()=>{
    const run=createHandler(config)
    const tasks:PlanInput[]=[example,
      {version:2,task:'doctor_lab_explanation',sections:['platelets']},
      {version:2,task:'patient_consultation_explanation',sections:['reason','plan']},
      {version:2,task:'patient_medication_instructions',sections:['dose','frequency','timing']},
      {version:2,task:'doctor_record_summary',sections:['laboratory','notes','consultations']}]
    for(const body of tasks){
      const r=await run(request(body));expect(r.status).toBe(200);expect(await r.json()).toEqual({version:2,task:body.task,order:body.sections.map((_,i)=>i),generatedBy:'mock'})
    }
  })
  it('Gemini API adapter sends only permitted task/labels and accepts a complete permutation',async()=>{
    const fetcher=vi.fn(async()=>new Response(JSON.stringify({candidates:[{finishReason:'STOP',content:{parts:[{text:'{"order":[2,0,1]}'}]}}]}),{status:200}))
    const run=createHandler(providerConfig,createGeminiProvider(providerConfig,fetcher as typeof fetch))
    expect(await (await run(request(example))).json()).toEqual({version:2,task:example.task,order:[2,0,1],generatedBy:'gemini'})
    expect(fetcher).toHaveBeenCalledTimes(1)
    const call=fetcher.mock.calls[0] as unknown as [string,RequestInit]
    expect(call[0]).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-test:generateContent')
    expect(new Headers(call[1].headers).get('x-goog-api-key')).toBe('fictional-test-key')
    expect(call[1].body).not.toContain('11.8')
    expect(call[1].body).not.toContain('fictional-patient')
  })
  it('invalid provider output and timeout fall back without generated claims',async()=>{
    for(const bad of [{order:[0,0,1]},{order:[0,1]},{order:[0,1,3]},{order:[0,1,2],diagnosis:'invented'}]){
      const run=createHandler(providerConfig,async()=>bad)
      expect(await (await run(request(example))).json()).toMatchObject({generatedBy:'fallback',order:[0,1,2]})
    }
    const slow=createHandler(providerConfig,()=>new Promise(()=>{}),Date.now,2)
    expect(await (await slow(request(example))).json()).toMatchObject({generatedBy:'fallback'})
  })
  it('rate limits requests; no provider calls for rejected request',async()=>{
    const run=createHandler(config,undefined,()=>1234)
    for(let i=0;i<30;i++)expect((await run(request(example))).status).toBe(200)
    expect((await run(request(example))).status).toBe(429)
  })
  it('browser client refuses nonlocal endpoints and arbitrary metadata',async()=>{
    const fetcher=vi.fn()
    expect((await organizeReferences(example.task,['other_test'],'https://evil.example/api',fetcher)).generatedBy).toBe('fallback')
    expect((await organizeReferences(example.task,['patient text'],url,fetcher)).generatedBy).toBe('fallback')
    expect(fetcher).not.toHaveBeenCalled()
  })
})
describe('shared gateway integration with both source-based explanations',()=>{
  const organize=(task:Parameters<typeof organizeReferences>[0],sections:readonly string[])=>organizeReferences(task,sections,url,adapter(createHandler(providerConfig,async input=>({order:input.sections.map((_,i)=>i).reverse()}))))
  it('patient and doctor lab comparisons agree using the same original fictional sample',()=>{
    const patient=aiDemoLabResults.map(compareLaboratoryResult)
    const doctor=explainAuthorizedReport(detail,record,route,route.workplaceId,fixtureTime)
    expect(doctor.map(r=>r.classification)).toEqual(['below','within','above'])
    expect(patient.map(r=>r?.comparison)).toEqual(['Below reference range','Within reference range','Above reference range'])
    expect(doctor.map(r=>r.value)).toEqual(patient.map(r=>r?.value))
    expect(labSection(doctor[1]!.testName)).toBe('white_blood_cells')
  })
  it('patient data and medication wording remain unchanged even if references reorder',async()=>{
    const lab=buildPatientInsight(base)
    const organized=await organizePatientInsight(lab,organize)
    expect(organized.plan.generatedBy).toBe('gemini')
    if(lab.task!=='patient_lab_explanation'||organized.insight.task!=='patient_lab_explanation')throw Error('wrong task')
    expect(organized.insight.rows).toEqual([...lab.rows].reverse())
    const consultation=buildPatientInsight({...base,recordType:'consultation',recordSource:'hospital_verified',payload:{chiefComplaint:'Exact recorded reason',plan:'Exact recorded plan'}})
    const visit=await organizePatientInsight(consultation,organize)
    if(consultation.task!=='patient_consultation_explanation'||visit.insight.task!=='patient_consultation_explanation')throw Error('wrong task')
    expect(visit.insight.sections).toEqual([...consultation.sections].reverse())
    const rx=buildPatientInsight({...base,recordType:'prescription',recordSource:'hospital_verified',payload:{drug:'Fictional medicine',frequency:'Weekly'}})
    const result=await organizePatientInsight(rx,organize)
    if(rx.task!=='patient_medication_instructions'||result.insight.task!=='patient_medication_instructions')throw Error('wrong task')
    expect(result.insight.instructions).toEqual([...rx.instructions].reverse())
    expect(result.insight.needsClarification).toBe(true)
  })
  it('doctor overview never sends full facts and fails closed if access changes during generation',async()=>{
    let source='',allow=true
    const transport=doctorTransport(s=>{source=s},organize)
    const overview=await generateCheckedDoctorOverview(route,'w1',[record],async()=>detail,transport,()=>allow,()=>fixtureTime)
    expect(source).toBe('gemini');expect(overview.recordCount).toBe(1)
    await expect(generateCheckedDoctorOverview(route,'w1',[record],async()=>detail,doctorTransport(()=>{allow=false},organize),()=>allow,()=>fixtureTime)).rejects.toThrow()
  })
  it('doctor individual report rechecks permission after provider call',async()=>{
    let active=true
    await expect(readCheckedLabExplanation(record,route,'w1',async()=>detail,()=>active,()=>fixtureTime,async rows=>{active=false;return rows})).rejects.toThrow()
  })
})
