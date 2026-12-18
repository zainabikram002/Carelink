import type { ModuleA } from '../../contract/api'
import { pendingA } from '../pending'

export function mockA(): ModuleA {
  return {
    auth: { ...pendingA.auth },
    verification: { ...pendingA.verification },
    access: { ...pendingA.access },
    healthCard: { ...pendingA.healthCard },
    audit: { ...pendingA.audit },
    notifications: { ...pendingA.notifications },
  }
}
