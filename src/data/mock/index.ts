import type { Api } from '../../contract/api'
import { mockA } from './a'
import { mockB } from './b'
import { mockC } from './c'
import { mockD } from './d'

export function createMockApi(): Api {
  return { ...mockA(), ...mockB(), ...mockC(), ...mockD() }
}
