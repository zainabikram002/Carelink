import type { ModuleA } from '../../contract/api'
import type { GetClient } from './client'
import { pendingA } from '../pending'

export function supabaseA(getClient: GetClient): ModuleA {
  // Acquire the client inside each implemented method, never at import time.
  void getClient
  return {
    auth: { ...pendingA.auth },
    verification: { ...pendingA.verification },
    access: { ...pendingA.access },
    healthCard: { ...pendingA.healthCard },
    audit: { ...pendingA.audit },
    notifications: { ...pendingA.notifications },
  }
}
