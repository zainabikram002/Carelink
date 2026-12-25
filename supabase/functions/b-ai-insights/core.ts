// Isolated fictional demo only. No database reads, identifiers, diagnoses, record
// text, measurements or credentials from the browser are accepted by this API.
const allowedSections = {
  patient_lab_explanation: ['hemoglobin','white_blood_cells','platelets','other_test'],
  doctor_lab_explanation: ['hemoglobin','white_blood_cells','platelets','other_test'],
  patient_consultation_explanation: ['reason','findings','assessment','plan','medication','tests','follow_up'],
  patient_medication_instructions: ['medicine_name','form','strength','dose','route','frequency','timing','duration','food','instructions','start','status','stop'],
  doctor_record_summary: ['history','conditions','currentMedications','previousMedications','allergies','consultations','laboratory','notes','uploads'],
} as const
export type Task = keyof typeof allowedSections
export type PlanInput = { version: 2; task: Task; sections: string[] }
export type PlanResult = { version: 2; task: Task; order: number[]; generatedBy: 'mock'|'gemini'|'fallback' }
type Provider = (input: PlanInput, signal: AbortSignal) => Promise<unknown>
export type Config = { enabled: boolean; provider: 'mock'|'gemini'; apiKey?: string; model?: string }
const MAX_BODY = 8192
const MAX_SECTIONS = 100
function object(v: unknown): Record<string, unknown> | null {
  return v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null
}
function exactKeys(v: Record<string, unknown>, keys: string[]) {
  return Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v,k))
}
export function parsePlanInput(value: unknown): PlanInput | null {
  const v = object(value)
  if (!v || !exactKeys(v,['version','task','sections']) || v.version !== 2 || typeof v.task !== 'string' || !Object.hasOwn(allowedSections,v.task) || !Array.isArray(v.sections) || v.sections.length < 1 || v.sections.length > MAX_SECTIONS) return null
  const task = v.task as Task
  const allowed: readonly string[] = allowedSections[task]
  if (!v.sections.every(s => typeof s === 'string' && allowed.includes(s))) return null
  return { version: 2, task, sections: [...v.sections] as string[] }
}
export function parseOrder(value: unknown, length: number): number[] | null {
  const v = object(value)
  if (!v || !exactKeys(v,['order']) || !Array.isArray(v.order) || v.order.length !== length ||
    !v.order.every(i => typeof i === 'number' && Number.isInteger(i) && i >= 0 && i < length) || new Set(v.order).size !== length) return null
  return [...v.order] as number[]
}
export function readConfig(env: Record<string,string|undefined>): Config {
  const enabled = env.CARELINK_AI_LOCAL_DEMO === 'true'
  const provider = env.CARELINK_AI_PROVIDER ?? 'mock'
  if (provider !== 'mock' && provider !== 'gemini') throw Error('INVALID_PROVIDER')
  if (!enabled || provider === 'mock') return { enabled, provider: 'mock' }
  const model=env.GEMINI_MODEL, apiKey=env.GEMINI_API_KEY
  if (!apiKey || !model || !/^gemini-[a-z0-9.-]{1,80}$/.test(model)) throw Error('GEMINI_CONFIGURATION_REQUIRED')
  return { enabled, provider, apiKey, model }
}
export function isLocalSupabase(env: Record<string,string|undefined>) {
  return !env.DENO_DEPLOYMENT_ID && ['http://kong:8000','http://127.0.0.1:54321','http://localhost:54321','http://kong:8000/'].includes(env.SUPABASE_URL ?? '')
}
export const mockProvider: Provider = async input => ({ order: input.sections.map((_,i) => i) })
export function createGeminiProvider(config: Config, fetcher: typeof fetch = fetch): Provider {
  if (!config.enabled || config.provider !== 'gemini' || !config.apiKey || !config.model) throw Error('GEMINI_CONFIGURATION_REQUIRED')
  return async (input,signal) => {
    const safe = parsePlanInput(input)
    if (!safe) throw Error('INVALID_INPUT')
    const response=await fetcher('https://generativelanguage.googleapis.com/v1beta/models/'+encodeURIComponent(config.model!)+':generateContent',{
      method:'POST',redirect:'error',signal,headers:{'Content-Type':'application/json','x-goog-api-key':config.apiKey!},
      body:JSON.stringify({
        systemInstruction:{parts:[{text:'Organize fictional source section references for readability, not medical priority. Return each zero-based index exactly once. Do not provide medical advice, text, facts, diagnoses, or additional keys.'}]},
        contents:[{role:'user',parts:[{text:JSON.stringify({task:safe.task,sections:safe.sections.map((section,index)=>({index,section}))})}]}],
        generationConfig:{responseMimeType:'application/json',responseJsonSchema:{type:'object',properties:{order:{type:'array',items:{type:'integer'},minItems:safe.sections.length,maxItems:safe.sections.length}},required:['order'],additionalProperties:false},maxOutputTokens:2048}
      })
    })
    if (!response.ok || !response.body) throw Error('PROVIDER_UNAVAILABLE')
    const text=await boundedText(response.body,64_000)
    const raw=JSON.parse(text)
    const candidate=Array.isArray(raw?.candidates)&&raw.candidates.length===1?raw.candidates[0]:null
    if (!candidate || candidate.finishReason!=='STOP' || !Array.isArray(candidate.content?.parts)) throw Error('PROVIDER_OUTPUT')
    const parts=candidate.content.parts.filter((p:{thought?:boolean})=>!p.thought)
    if (parts.length!==1 || typeof parts[0]?.text!=='string') throw Error('PROVIDER_OUTPUT')
    return JSON.parse(parts[0].text)
  }
}
async function boundedText(body: ReadableStream<Uint8Array>, limit: number) {
  const reader=body.getReader(), decoder=new TextDecoder()
  let size=0,text=''
  try {
    for (;;) {
      const chunk=await reader.read()
      if (chunk.done) return text+decoder.decode()
      size+=chunk.value.byteLength
      if (size>limit) throw Error('BODY_TOO_LARGE')
      text+=decoder.decode(chunk.value,{stream:true})
    }
  } finally { await reader.cancel().catch(()=>undefined); reader.releaseLock() }
}
function localOrigin(origin: string|null): origin is string {
  if (!origin) return false
  try { const u=new URL(origin); return u.protocol==='http:' && ['127.0.0.1','localhost'].includes(u.hostname) && !!u.port && u.origin===origin }
  catch { return false }
}
/** A local demo does not authenticate real patient identities. It handles
 * categorical references only, and cannot read medical data or accept free text. */
export function createHandler(config: Config, provider: Provider = config.provider==='gemini' ? createGeminiProvider(config) : mockProvider, clock=Date.now, timeoutMs=10_000) {
  let windowStart=0, calls=0
  return async (request: Request): Promise<Response> => {
    const origin=request.headers.get('origin')
    const headers: Record<string,string>={'Content-Type':'application/json','Cache-Control':'no-store','Vary':'Origin'}
    if (localOrigin(origin)) Object.assign(headers,{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type'})
    const answer=(status:number,body:unknown)=>new Response(JSON.stringify(body),{status,headers})
    if (!config.enabled) return answer(503,{error:'DEMO_DISABLED'})
    if (!localOrigin(origin)) return answer(403,{error:'LOCAL_ORIGIN_REQUIRED'})
    if (request.method==='OPTIONS') return new Response(null,{status:204,headers})
    if (request.method!=='POST') return answer(405,{error:'METHOD_NOT_ALLOWED'})
    if (request.headers.get('content-type')?.split(';')[0]?.trim()!=='application/json' || !request.body) return answer(415,{error:'JSON_REQUIRED'})
    let input:PlanInput|null
    try { input=parsePlanInput(JSON.parse(await boundedText(request.body,MAX_BODY))) }
    catch { return answer(400,{error:'INVALID_REQUEST'}) }
    if (!input) return answer(400,{error:'INVALID_REQUEST'})
    const now=clock()
    if(now-windowStart>=60_000 || now<windowStart){windowStart=now;calls=0}
    if (++calls>30) return answer(429,{error:'RATE_LIMITED'})
    const controller=new AbortController()
    let timer: ReturnType<typeof setTimeout>|undefined
    try {
      const timeout = new Promise<never>((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error('TIMEOUT'))},timeoutMs)})
      const raw=await Promise.race([provider(structuredClone(input),controller.signal),timeout])
      const order=parseOrder(raw,input.sections.length)
      if(!order)throw Error('UNSUPPORTED_ORDER')
      return answer(200,{version:2,task:input.task,order,generatedBy:config.provider} satisfies PlanResult)
    } catch {
      return answer(200,{version:2,task:input.task,order:input.sections.map((_,i)=>i),generatedBy:'fallback'} satisfies PlanResult)
    } finally { clearTimeout(timer);controller.abort() }
  }
}
