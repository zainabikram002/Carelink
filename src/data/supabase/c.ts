import type { ModuleC } from '../../contract/api'
import type { SupabaseAdapter } from './client'
import { pendingC } from '../pending'

export const supabaseC: SupabaseAdapter<ModuleC> = () => {
  return {
    doctor: { ...pendingC.doctor },
    clinical: { ...pendingC.clinical },
    booking: { ...pendingC.booking },
  }
}
