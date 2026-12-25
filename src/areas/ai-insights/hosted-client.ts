import { aiPresentationOrder } from '../../data'
import { allowedSections, type AiTask, type Plan } from './client'

export const hostedAiAvailable = () => !!aiPresentationOrder
/** Exactly one task is sent, never the local sections or clinical facts. */
export async function organizeHostedReferences(task:AiTask,sections:readonly string[],request=aiPresentationOrder):Promise<Plan>{
  if(!request||!Object.hasOwn(allowedSections,task))throw Error('AI_UNAVAILABLE')
  const fixed:readonly string[]=allowedSections[task]
  if(sections.length>1000||sections.some(s=>!fixed.includes(s)))throw Error('AI_INVALID_SECTIONS')
  const raw=await request(task) as {version?:unknown;task?:unknown;order?:unknown;generatedBy?:unknown}|null
  if(!raw||Object.keys(raw).length!==4||raw.version!==3||raw.task!==task||!['gemini','fallback'].includes(String(raw.generatedBy))||!Array.isArray(raw.order)||raw.order.length!==fixed.length||new Set(raw.order).size!==fixed.length||!raw.order.every(i=>typeof i==='number'&&Number.isInteger(i)&&i>=0&&i<fixed.length))throw Error('AI_INVALID_PLAN')
  // Apply generic category ranks locally. Within every category, preserve source order.
  const rank=new Map(raw.order.map((i:number,n:number)=>[fixed[i]!,n]))
  const order=sections.map((_,i)=>i).sort((a,b)=>rank.get(sections[a]!)!-rank.get(sections[b]!)!||a-b)
  return {order,generatedBy:raw.generatedBy as 'gemini'|'fallback'}
}
