import type { Api } from '../../contract/api'
import type { Site } from '../../contract/enums'
import { createMockAuth } from './auth'
import { mockA } from './a'
import { mockB } from './b'
import { mockC } from './c'
import { mockD } from './d'

export function createMockWorkspace(site: Site, storage?: Storage) {
  const { auth, demo } = createMockAuth(site, storage)
  const api: Api = { ...mockA(auth), ...mockB(), ...mockC(), ...mockD() }
  return { api, demo }
}

export function createMockApi(site: Site = 'portal'): Api {
  return createMockWorkspace(site).api
}
