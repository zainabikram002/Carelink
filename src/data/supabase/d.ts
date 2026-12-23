import { z } from 'zod'
import { emergencyReviews } from '../../contract/enums'
import { adminOperations } from './d-operations'
import { loadEvidence, type EvidenceKind } from './d-evidence'
import type { ModuleD, ModuleA } from '../../contract/api'
import type { RequestStatus } from '../../contract/enums'
import { ApiError, errorMessages, type ErrorCode } from '../../contract/errors'
import type { SupabaseAdapter, GetClient } from './client'
import { pendingD } from '../pending'

export interface QueueRow {
  id: string
  name: string
  kind: 'affiliation' | 'clinic' | 'doctor' | 'hospital' | 'laboratory'
  status: RequestStatus
  doctorId?: string
  department?: string | null
  registration?: string
  licence?: string
  invitation?: boolean
  createdAt: string
}

async function rpc<T>(client: GetClient, name: string, args: Record<string, unknown>): Promise<T> {
  const {data,error} = await client().rpc(name,args)
  if (error) throw new ApiError(Object.hasOwn(errorMessages,error.message) ? error.message as ErrorCode : 'FORBIDDEN')
  return data
}

export function adminQueue(client: GetClient) {
  const queue = () => rpc<QueueRow[]>(client,'d_dashboard',{section:'queue'})
  return Object.assign(queue, {
    preview: (id: string, kind: EvidenceKind, signal: AbortSignal, user: string, auth: ModuleA['auth']) =>
      loadEvidence(client, id, kind, signal, user, auth, queue),
  })
}

// Keep arbitrary server fields out of dashboard cards, toasts and cached events.
const count = z.number().int().safe().nonnegative()
const hospitalStats = z.object({affiliated:count,pending:count,suspended:count}).partial()
const platformStats = z.object({patients:count,doctors:count,hospitals:count,laboratories:count,
  clinics:count,flags:count,emergencies:count}).partial()
const emergencyFeed = z.array(z.object({
  id:z.string().uuid(),doctorUserId:z.string().uuid(),patientMaskedId:z.string().regex(/^CL-••••-[a-z0-9]{4}$/i),
  openedAt:z.string().datetime({offset:true}),status:z.enum(emergencyReviews),
}))
function counts(schema:typeof hospitalStats | typeof platformStats, data:unknown):Record<string,number> {
  return Object.fromEntries(Object.entries(schema.parse(data)).filter((pair):pair is [string,number]=>typeof pair[1]==='number'))
}

export const supabaseD: SupabaseAdapter<ModuleD> = client => ({
  affiliations: {
    submitAffiliationRequest: (hospital_id,info) => rpc(client,'submit_affiliation_request',{hospital_id,info}),
    respondAffiliationInfo: (id,info) => rpc(client,'respond_affiliation_info',{id,info}),
    acceptHospitalInvite: id => rpc(client,'accept_hospital_invite',{id}),
    withdrawRequest: (kind,id) => rpc(client,'withdraw_request',{kind,id}),
    inviteDoctor: (hospital_id,doctor_email) => rpc(client,'invite_doctor',{hospital_id,doctor_email}),
    reviewAffiliation: (id,decision,note) => rpc(client,'review_affiliation',{id,decision,note}),
    submitClinicApplication: payload => rpc(client,'submit_clinic_application',{payload}),
    reviewClinicApplication: (id,decision,note) => rpc(client,'review_clinic_application',{id,decision,note}),
  },
  admin: {
    ...pendingD.admin,
    addInvestigationNote: (entity_type,entity_id,note) => rpc(client,"add_investigation_note",{entity_type,entity_id,note}),
    getHospitalStats: async () => counts(hospitalStats,await rpc(client,'d_dashboard',{section:'hospital'})),
    getPlatformStats: async () => counts(platformStats,await rpc(client,'d_dashboard',{section:'platform'})),
    listActivity: () => rpc(client,'d_dashboard',{section:'activity'}),
    getEmergencyFeed: async () => emergencyFeed.parse(await rpc(client,'d_dashboard',{section:'emergency'})),
  },
})

export type Section = 'people' | 'hospital' | 'laboratory' | 'flags'
export type DirectoryEntry = {id:string; name:string; status:string; verification?:string}
export const directory = (client:GetClient) => Object.assign(
  (section:Section) => rpc<DirectoryEntry[]>(client,'d_directory',{section}),
  {
    // Production exposes only the reviewed enrollment publication workflow.
    controls: (auth:ModuleA['auth'],user:string) => {
      const controls = adminOperations(client,auth,user)
      if(import.meta.env.DEV && import.meta.env.MODE==='admin' &&
        import.meta.env.VITE_SUPABASE_URL==='http://127.0.0.1:54321' &&
        import.meta.env.VITE_D_LOCAL_ADMIN_REHEARSAL==='true') return controls
      const policy = controls.policy
      return policy ? {policy:{read:policy.read,publish:policy.publish}} : {}
    },
  },
)

export const watchEmergencies = (client:GetClient) => (refresh:()=>void) => {
  // Never register a platform feed on the public website.
  if (import.meta.env.MODE === 'portal') throw new ApiError('FORBIDDEN')
  const db=client()
  const channel=db.channel('admin-emergency-refresh')
    .on('postgres_changes',{event:'UPDATE',schema:'public',table:'d_feed_signal'},refresh)
    .subscribe()
  return ()=>{void db.removeChannel(channel)}
}
