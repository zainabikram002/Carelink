import type { ModuleC } from '../../contract/api'
import type { GetClient } from './client'
import { pendingC } from '../pending'

export function supabaseC(getClient: GetClient): ModuleC {
  // Acquire the client inside each implemented method, never at import time.
  void getClient
  return {
    doctor: { ...pendingC.doctor },
    clinical: { ...pendingC.clinical },
    booking: { ...pendingC.booking },
  }
}
