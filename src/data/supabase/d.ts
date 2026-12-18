import type { ModuleD } from '../../contract/api'
import type { GetClient } from './client'
import { pendingD } from '../pending'

export function supabaseD(getClient: GetClient): ModuleD {
  // Acquire the client inside each implemented method, never at import time.
  void getClient
  return {
    affiliations: { ...pendingD.affiliations },
    admin: { ...pendingD.admin },
  }
}
