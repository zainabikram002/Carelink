import type { ModuleB } from '../../contract/api'
import { pendingB } from '../pending'

export function mockB(): ModuleB {
  return {
    patient: { ...pendingB.patient },
    records: { ...pendingB.records },
    lab: { ...pendingB.lab },
  }
}
