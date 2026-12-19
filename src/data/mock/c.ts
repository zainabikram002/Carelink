import type { ModuleC } from '../../contract/api'
import { pendingC } from '../pending'

export function mockC(): ModuleC {
  return {
    doctor: { ...pendingC.doctor },
    clinical: { ...pendingC.clinical },
    booking: { ...pendingC.booking },
  }
}
