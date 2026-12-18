import type { ModuleB } from '../../contract/api'
import type { GetClient } from './client'
import { pendingB } from '../pending'

export function supabaseB(getClient: GetClient): ModuleB {
  // Acquire the client inside each implemented method, never at import time.
  void getClient
  return {
    patient: { ...pendingB.patient },
    records: { ...pendingB.records },
    lab: { ...pendingB.lab },
  }
}
