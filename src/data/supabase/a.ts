import type { ModuleA } from '../../contract/api'
import type { SupabaseAdapter } from './client'
import { pendingA } from '../pending'

export const supabaseA: SupabaseAdapter<ModuleA> = () => {
  return {
    auth: { ...pendingA.auth },
    verification: { ...pendingA.verification },
    access: { ...pendingA.access },
    healthCard: { ...pendingA.healthCard },
    audit: { ...pendingA.audit },
    notifications: { ...pendingA.notifications },
  }
}
