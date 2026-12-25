// Browser adapter for the development-only shared reference planner.
// Never forwards identities, source wording, lab values, or API keys.
export type AiTask = 'patient_lab_explanation'|'doctor_lab_explanation'|'patient_consultation_explanation'|'patient_medication_instructions'|'doctor_record_summary'
export type OrganizationSource = 'mock'|'gemini'|'fallback'
export type Plan = { order:number[]; generatedBy:OrganizationSource }
export const allowedSections = {
  patient_lab_explanation: ['hemoglobin','white_blood_cells','platelets','other_test'],
  doctor_lab_explanation: ['hemoglobin','white_blood_cells','platelets','other_test'],
  patient_consultation_explanation: ['reason','findings','assessment','plan','medication','tests','follow_up'],
  patient_medication_instructions: ['medicine_name','form','strength','dose','route','frequency','timing','duration','food','instructions','start','status','stop'],
  doctor_record_summary: ['history','conditions','currentMedications','previousMedications','allergies','consultations','laboratory','notes','uploads'],
} as const
const endpointFrom=(value:unknown)=>{
  if(typeof value!=='string')return null
  try {
    const url=new URL(value)
    if(url.protocol!=='http:'||!['127.0.0.1','localhost'].includes(url.hostname)||url.username||url.password||url.search||url.hash)return null
    if (url.port==='8787' && url.pathname==='/ai-insights' || url.port==='54321' && url.pathname==='/functions/v1/b-ai-insights') return url.href
  } catch { /* Invalid configuration must not send requests. */ }
  return null
}
export function demoGatewayUrl() {
  return import.meta.env.DEV && import.meta.env.VITE_DATA_MODE==='mock' ? endpointFrom(import.meta.env.VITE_AI_DEMO_GATEWAY_URL) : null
}
export function labSection(name:string) {
  const n=name.trim().toLowerCase()
  return ['hemoglobin','haemoglobin','hb','hgb'].includes(n)?'hemoglobin':['wbc','white blood cell count','white blood cells'].includes(n)?'white_blood_cells':['platelets','platelet count'].includes(n)?'platelets':'other_test'
}
export async function organizeReferences(task:AiTask,sections:readonly string[],endpoint=demoGatewayUrl(),fetcher:typeof fetch=fetch):Promise<Plan>{
  const order=sections.map((_,i)=>i)
  if (!endpoint) return {order,generatedBy:'mock'}
  if (!endpointFrom(endpoint) || !Object.hasOwn(allowedSections,task) || sections.length===0 || sections.length>100 || sections.some(section=>!(allowedSections[task] as readonly string[]).includes(section))) return {order,generatedBy:'fallback'}
  const controller=new AbortController()
  const timer=setTimeout(()=>controller.abort(),12_000)
  try {
    const res=await fetcher(endpoint,{method:'POST',credentials:'omit',redirect:'error',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({version:2,task,sections}),signal:controller.signal})
    if(!res.ok)throw Error('GATEWAY_UNAVAILABLE')
    const raw=await res.json()
    if(!raw||Object.keys(raw).length!==4||raw.version!==2||raw.task!==task||!['gemini','mock','fallback'].includes(raw.generatedBy)||!Array.isArray(raw.order)||raw.order.length!==sections.length||new Set(raw.order).size!==sections.length||!raw.order.every((i:unknown)=>typeof i==='number'&&Number.isInteger(i)&&i>=0&&i<sections.length))throw Error('INVALID_PLAN')
    return {order:raw.order,generatedBy:raw.generatedBy}
  }catch{return {order,generatedBy:'fallback'}}
  finally{clearTimeout(timer)}
}
export function ordered<T>(items:readonly T[],plan:Plan):T[]{return plan.order.map(i=>items[i]!)}
export function organizationLabel(source:OrganizationSource) {
  return source==='gemini'?'Organized by Gemini · original source wording and values preserved':source==='fallback'?'AI unavailable · showing verified source-based explanation':'Mock organization · no external AI call'
}
