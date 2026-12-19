import type { Api } from '../../contract/api'
import type { Site } from '../../contract/enums'
import { createMockAuth } from './auth'
import { mockA } from './a'
import { createBMockAdapter } from './b'
import { mockC } from './c'
import { mockD } from './d'
import { sessionBoundB } from './session-bound'

export function createMockWorkspace(site: Site, storage?: Storage) {
  const { auth, demo } = createMockAuth(site, storage)
  const api: Api = { ...mockA(auth), ...sessionBoundB(auth, createBMockAdapter(), site === 'portal'), ...mockC(), ...mockD() }
  return { api, demo }
}

export function createMockApi(site: Site = 'portal'): Api {
  return createMockWorkspace(site).api
}
