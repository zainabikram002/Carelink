import type { ModuleD } from '../../contract/api'
import { pendingD } from '../pending'

export function mockD(): ModuleD {
  return {
    affiliations: { ...pendingD.affiliations },
    admin: { ...pendingD.admin },
  }
}
