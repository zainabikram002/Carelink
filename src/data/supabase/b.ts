import type { ModuleB } from '../../contract/api'
import type { SupabaseAdapter } from './client'
import { pendingB } from '../pending'

export const supabaseB: SupabaseAdapter<ModuleB> = () => {
  return {
    patient: { ...pendingB.patient },
    records: { ...pendingB.records },
    lab: { ...pendingB.lab },
  }
}
