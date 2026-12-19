import type { ModuleD } from '../../contract/api'
import type { SupabaseAdapter } from './client'
import { pendingD } from '../pending'

export const supabaseD: SupabaseAdapter<ModuleD> = () => {
  return {
    affiliations: { ...pendingD.affiliations },
    admin: { ...pendingD.admin },
  }
}
