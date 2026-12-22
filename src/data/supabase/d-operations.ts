import { z } from 'zod'
import { ApiError } from '../../contract/errors'
import type { ModuleA } from '../../contract/api'
import type { AdminControls, Submit } from '../d-admin'
import type { GetClient } from './client'
import { requireReviewer } from './d-evidence'

const uuid = z.string().uuid()
const reason = z.string().trim().min(1).max(1000)
const status = z.enum(['active','suspended'])
const integer = z.number().int().safe()
const operationSchema = z.discriminatedUnion('kind', [
  z.object({kind:z.literal('organization_status'), organizationType:z.enum(['hospital','laboratory']),
    organizationId:uuid, expectedStatus:status, status, reason}).strict(),
  z.object({kind:z.literal('platform_setting'),key:z.string().min(1),expectedValue:integer,value:integer,reason}).strict(),
  z.object({kind:z.literal('investigation_close'),flagId:uuid,expectedResolvedAt:z.null(),reason}).strict(),
])
const receipt = z.object({ok:z.literal(true),operationId:uuid,result:z.unknown()})

// Proposed read projections only. Reject unknown shapes or extra fields instead of
// forwarding arbitrary account, evidence or clinical data to the view.
const settings = z.array(z.object({key:z.string().min(1),label:z.string().min(1),
  unit:z.string(),value:integer,min:integer,max:integer}).strict())
  .refine(rows=>new Set(rows.map(r=>r.key)).size===rows.length &&
    rows.every(r=>r.min<=r.value && r.value<=r.max))
const notes = z.array(z.object({id:uuid,flagId:uuid,createdAt:z.string().datetime({offset:true}),
  note:z.string().max(1000)}).strict())

export function adminOperations(client:GetClient, auth:ModuleA['auth'], reviewer:string):AdminControls {
  const check = async () => requireReviewer(await auth.getSession(),reviewer)
  const read = async (name:string,args:Record<string,string>) => {
    await check()
    const {error,data} = await client().rpc(name,args)
    if(error) throw new ApiError('FORBIDDEN')
    await check()
    return data
  }
  const readRules = async () => settings.parse(await read('a_admin_get_operation_settings',{}))
  const submit:Submit = async (intent,password)=>{
    const parsed = operationSchema.safeParse(intent)
    if(!parsed.success || !password) throw new ApiError('VALIDATION_FAILED')
    const operation = parsed.data
    if(operation.kind==='organization_status' && operation.expectedStatus===operation.status)
      throw new ApiError('INVALID_TRANSITION')
    if(operation.kind==='platform_setting'){
      const rule = (await readRules()).find(row=>row.key===operation.key)
      if(!rule || rule.value!==operation.expectedValue || rule.value===operation.value)
        throw new ApiError('INVALID_TRANSITION')
      if(operation.value<rule.min || operation.value>rule.max) throw new ApiError('VALIDATION_FAILED')
    }
    await check()
    // No challenge tokens or password are cached, returned or passed to PostgREST.
    const {error,data} = await client().functions.invoke('a-admin-action',{body:{operation,password}})
    if(error || !receipt.safeParse(data).success || !Object.hasOwn(data,'result'))
      throw new ApiError('REAUTH_REQUIRED')
    await check()
  }
  return {
    organization:submit,
    policy:{read:readRules,submit},
    investigation:{
      history:async id=>{
        const rows = notes.parse(await read('a_admin_get_investigation',{flag_id:uuid.parse(id)}))
        if(rows.some(row=>row.flagId!==id)) throw new ApiError('FORBIDDEN')
        return rows
      },
      close:submit,
    },
  }
}
