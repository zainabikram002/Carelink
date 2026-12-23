import { createGeminiProvider, parseOrder, type Config, type Task, type PlanInput } from './core.ts'

// These lists are constant: a request never reveals which findings, records, or
// categories are present for the patient. The provider receives only this list.
export const fixedSections = {
  patient_lab_explanation: ['hemoglobin','white_blood_cells','platelets','other_test'],
  doctor_lab_explanation: ['hemoglobin','white_blood_cells','platelets','other_test'],
  patient_consultation_explanation: ['reason','findings','assessment','plan','medication','tests','follow_up'],
  patient_medication_instructions: ['medicine_name','form','strength','dose','route','frequency','timing','duration','food','instructions','start','status','stop'],
  doctor_record_summary: ['history','conditions','currentMedications','previousMedications','allergies','consultations','laboratory','notes','uploads'],
} as const satisfies Record<Task, readonly string[]>
type HostedConfig = { origin: string; enabled: boolean; provider: Config }
type Access = { userId: string; loginId: string; role: 'patient'|'doctor'; ctxType: string|null; ctxId: string|null; expiresAt: string }
type Dependencies = { authorize: (bearer: string, task: Task) => Promise<Access|null>; reserve: (access: Access, task: Task) => Promise<boolean>; organize: (input: PlanInput, signal: AbortSignal) => Promise<unknown> }
const exact = (v: unknown): v is {version:3;task:Task} => !!v && typeof v==='object' && !Array.isArray(v) && Object.keys(v).length===2 && 'version' in v && v.version===3 && 'task' in v && typeof v.task==='string' && Object.hasOwn(fixedSections,v.task)
async function readSmall(request:Request){
  if(!request.body)throw Error('MISSING_BODY')
  const reader=request.body.getReader();const decoder=new TextDecoder('utf-8',{fatal:true});let size=0,text=''
  try{for(;;){const r=await reader.read();if(r.done)return JSON.parse(text+decoder.decode());size+=r.value.byteLength;if(size>256)throw Error('TOO_LARGE');text+=decoder.decode(r.value,{stream:true})}}
  finally{await reader.cancel().catch(()=>undefined);reader.releaseLock()}
}
function sameAccess(a:Access,b:Access|null){return !!b && a.userId===b.userId && a.loginId===b.loginId && a.role===b.role && a.ctxType===b.ctxType && a.ctxId===b.ctxId && Date.parse(b.expiresAt)>Date.now()}
function sessionIdFromBearer(bearer:string):string|null{
  try{
    const parts=bearer.split(' ');if(parts.length!==2||parts[0]!=='Bearer')return null
    const encoded=parts[1]?.split('.')[1];if(!encoded)return null
    const base64=encoded.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-encoded.length%4)%4)
    const payload=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(base64),c=>c.charCodeAt(0))))
    const id=payload?.session_id
    return typeof id==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)?id:null
  }catch{return null}
}
export function readHostedConfig(env: Record<string,string|undefined>): HostedConfig {
  const enabled=env.CARELINK_AI_HOSTED_ENABLED==='true'; const origin=env.CARELINK_PORTAL_ORIGIN??''
  if(!enabled)return {origin,enabled:false,provider:{enabled:false,provider:'mock'}}
  try{const u=new URL(origin);if(u.protocol!=='https:'||u.origin!==origin||u.username||u.password)throw Error()}catch{throw Error('AI_PORTAL_ORIGIN_REQUIRED')}
  if(!env.GEMINI_API_KEY||!env.GEMINI_MODEL||!/^gemini-[a-z0-9.-]{1,80}$/.test(env.GEMINI_MODEL))throw Error('AI_PROVIDER_CONFIGURATION_REQUIRED')
  return {origin,enabled:true,provider:{enabled:true,provider:'gemini',apiKey:env.GEMINI_API_KEY,model:env.GEMINI_MODEL}}
}
export function hostedDependencies(config:HostedConfig,url:string,key:string,serviceKey:string,send:typeof fetch=fetch):Dependencies{
  async function rpc(name:string,body:object,bearer:string){
    const r=await send(url+'/rest/v1/rpc/'+name,{method:'POST',redirect:'error',signal:AbortSignal.timeout(5000),headers:{'Content-Type':'application/json',apikey:key,Authorization:bearer},body:JSON.stringify(body)});
    if(!r.ok)throw Error('DENIED');return await r.json()
  }
  return {
    async authorize(bearer,task){try{const s=await rpc('a_session_state',{website:'portal'},bearer);const a=s?.active;const role=task.startsWith('patient_')?'patient':'doctor';const loginId=sessionIdFromBearer(bearer);if(a?.role!==role||a.accountStatus!=='active'||!s.roles?.includes(role)||typeof a.userId!=='string'||!loginId||typeof s.expiresAt!=='string'||!(Date.parse(s.expiresAt)>Date.now()))return null;
      return {userId:a.userId,loginId,role,ctxType:a.ctxType??null,ctxId:a.ctxId??null,expiresAt:s.expiresAt}}catch{return null}},
    async reserve(access,task){
      const r=await send(url+'/rest/v1/rpc/b_ai_reserve_order',{method:'POST',redirect:'error',signal:AbortSignal.timeout(5000),headers:{'Content-Type':'application/json',apikey:serviceKey,Authorization:`Bearer ${serviceKey}`},body:JSON.stringify({p_user_id:access.userId,p_login_id:access.loginId,p_task:task})})
      if(!r.ok)throw Error('DENIED');return await r.json()===true
    },
    organize:config.enabled?createGeminiProvider(config.provider,send):async()=>{throw Error('DISABLED')},
  }
}
/** Authenticated generic presentation planning. No supplied record ids, facts,
 * prompts or section labels are accepted. This endpoint cannot read records.
 * The app obtains facts separately through its existing guarded B/C services. */
export function createHostedHandler(config:HostedConfig,deps:Dependencies,timeoutMs=10000){
  return async(request:Request)=>{
    const origin=request.headers.get('origin');const headers:Record<string,string>={'Cache-Control':'no-store','Vary':'Origin','Content-Type':'application/json'}
    if(origin===config.origin&&!!origin)Object.assign(headers,{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type'})
    const reply=(status:number,body:object)=>new Response(JSON.stringify(body),{status,headers})
    if(!config.enabled)return reply(503,{error:'AI_DISABLED'})
    if(!origin||origin!==config.origin)return reply(403,{error:'FORBIDDEN'})
    if(request.method==='OPTIONS')return new Response(null,{status:204,headers})
    if(request.method!=='POST')return reply(405,{error:'METHOD_NOT_ALLOWED'})
    const bearer=request.headers.get('authorization');if(!bearer||!/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(bearer)||bearer.length>8192)return reply(401,{error:'UNAUTHENTICATED'})
    if(request.headers.get('content-type')?.split(';')[0]?.trim()!=='application/json')return reply(415,{error:'JSON_REQUIRED'})
    let value:unknown;try{value=await readSmall(request)}catch{return reply(400,{error:'INVALID_REQUEST'})}if(!exact(value))return reply(400,{error:'INVALID_REQUEST'});
    const task=value.task;let before:Access|null
    try{before=await deps.authorize(bearer,task);if(!before||before.role!==(task.startsWith('patient_')?'patient':'doctor')||!(Date.parse(before.expiresAt)>Date.now()))return reply(403,{error:'FORBIDDEN'});if(!await deps.reserve(before,task))return reply(429,{error:'RATE_LIMITED'})}catch{return reply(403,{error:'FORBIDDEN'})}
    const sections=[...fixedSections[task]];let order=sections.map((_,i)=>i);let generatedBy:'gemini'|'fallback'='fallback';const ctrl=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined
    try{const deadline=new Promise<never>((_,reject)=>{timer=setTimeout(()=>{ctrl.abort();reject(Error('TIMEOUT'))},timeoutMs)});const raw=await Promise.race([deps.organize({version:2,task,sections},ctrl.signal),deadline]);const parsed=parseOrder(raw,sections.length);if(parsed){order=parsed;generatedBy='gemini'}}catch{/* deterministic identity order on provider failure */}finally{clearTimeout(timer);ctrl.abort()}
    try{if(!sameAccess(before,await deps.authorize(bearer,task)))return reply(403,{error:'FORBIDDEN'})}catch{return reply(403,{error:'FORBIDDEN'})}
    return reply(200,{version:3,task,order,generatedBy})
  }
}
