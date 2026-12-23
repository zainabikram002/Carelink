import { z } from 'zod'
import { ApiError } from '../../contract/errors'
import type { ModuleA } from '../../contract/api'
import type { AdminControls, Submit } from '../d-admin'
import type { GetClient } from './client'
import { supabaseA } from './a'
import { nextPolicy, reviewedPolicies } from '../d-publication'
import { requireReviewer } from './d-evidence'

const uuid = z.string().uuid()
const time = z.string().datetime({offset:true})
const reason = z.string().trim().min(8).max(1000)
const status = z.enum(['active','suspended'])
const intent = z.discriminatedUnion('kind', [
  z.object({kind:z.literal('organization_status'), organizationType:z.enum(['hospital','laboratory']),
    organizationId:uuid, expectedStatus:status, status, reason}).strict(),
  z.object({kind:z.literal('investigation_close'),flagId:uuid,expectedResolvedAt:z.null(),reason}).strict(),
])
const challenge = z.object({operationId:uuid,expiresAt:time}).strict()
const policies = z.array(z.object({
  policyType:z.enum(['terms','privacy','emergency']),version:z.string().trim().min(1).max(64),
  contentSha256:z.string().regex(/^[a-f0-9]{64}$/),createdAt:time,
}).strict()).refine(rows=>new Set(rows.map(r=>r.policyType)).size===rows.length)
// A 155100 exposes stored values only. Reject contract drift and discard server labels.
function limit<K extends string,U extends string>(key:K,unit:U,max:number) {
  return z.object({key:z.literal(key),unit:z.literal(unit),label:z.string(),
    min:z.literal(1),max:z.literal(max),value:z.number().int().min(1).max(max)}).strict()
}
export const storedLimits = z.array(z.discriminatedUnion('key',[
  limit('access_idle_minutes','minutes',15),limit('emergency_minutes','minutes',120),
  limit('evidence_mib','MiB',10),limit('login_attempts','attempts',5),
])).max(4).refine(rows=>new Set(rows.map(row=>row.key)).size===rows.length)
  .transform(rows=>rows.map(({key,unit,value})=>({key,unit,value})))

// Strip actor and entity identifiers before the result reaches the query cache.
const history = z.object({id:uuid,resolvedAt:time.nullable(),
  notes:z.array(z.object({id:uuid,createdAt:time,note:z.string().min(1)}))})

export function adminOperations(client:GetClient, auth:ModuleA['auth'], reviewer:string):AdminControls {
  const service = supabaseA(client,'admin').adminOperations
  // The pre-integration D branch has no settings reader. Never substitute a raw RPC.
  const readSettings = 'getSettings' in service && typeof service.getSettings==='function'
    ? service.getSettings : undefined
  const check = async () => requireReviewer(await auth.getSession(),reviewer)
  async function scoped<T>(call:()=>Promise<T>){
    await check()
    const value = await call()
    await check()
    return value
  }
  const read = async()=>policies.parse(await scoped(service.getPolicies))
  async function confirm(operation:Parameters<typeof service.prepare>[0],password:string,result:z.ZodType) {
    const prepared = challenge.safeParse(await scoped(()=>service.prepare(operation)))
    if(!prepared.success || Date.parse(prepared.data.expiresAt)<=Date.now()) throw new ApiError('REAUTH_REQUIRED')
    const {operationId} = prepared.data
    const receipt = z.object({ok:z.literal(true),operationId:z.literal(operationId),result}).strict()
    const response = await service.confirm(operationId,password)
    await check()
    if(!receipt.safeParse(response).success) throw new ApiError('REAUTH_REQUIRED')
  }
  const submit:Submit = async (input,password)=>{
    const parsed = intent.safeParse(input)
    if(!parsed.success || !password) throw new ApiError('VALIDATION_FAILED')
    const operation = parsed.data
    if(operation.kind==='organization_status' && operation.expectedStatus===operation.status)
      throw new ApiError('INVALID_TRANSITION')
    const result = operation.kind==='organization_status'
      ? z.object({organizationType:z.literal(operation.organizationType),organizationId:z.literal(operation.organizationId),
          status:z.literal(operation.status)}).strict()
      : z.object({flagId:z.literal(operation.flagId),resolved:z.literal(true)}).strict()
    await confirm(operation,password,result)
  }
  return {
    organization:submit,
    policy:{
      read,
      publish:async(type,password)=>{
        if(!password) throw new ApiError('REAUTH_REQUIRED')
        const reviewed = await reviewedPolicies()
        const before = await read()
        const next = nextPolicy(before,reviewed)
        if(!next || next==='conflict' || next.operation.policyType!==type)
          throw new ApiError('INVALID_TRANSITION')
        await confirm(next.operation,password,z.object({
          policyType:z.literal(type),version:z.literal(next.operation.version),
        }).strict())
        const after = await read()
        if(after.length!==before.length+1 || nextPolicy(after,reviewed)==='conflict')
          throw new ApiError('INVALID_TRANSITION')
        return after
      },
      ...(readSettings ? {limits:async()=>storedLimits.parse(await scoped(()=>readSettings()))} : {}),
    },
    investigation:{
      history:async id=>{
        const flag = history.parse(await scoped(()=>service.getInvestigation(uuid.parse(id))))
        if(flag.id!==id) throw new ApiError('FORBIDDEN')
        return flag
      },
      close:submit,
    },
  }
}
