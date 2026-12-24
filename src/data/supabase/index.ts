import { createPatientOverview } from './b-patient-overview'
import { createBookingBackend } from '../../areas/booking/backend/rpc'
import { readChartRevision, watchChartSignals } from './chart-signals'
import { pendingD } from '../pending'
import type { Api } from '../../contract/api'
import type { Site } from '../../contract/enums'
import { supabaseA } from './a'
import { readPatientAccessActivity } from './a-patient-activity'
import { supabaseB, type SupabaseBWithRecordAttachments } from './b'
import { clinicalTransport, supabaseC } from './c'
import { supabaseD, adminQueue, directory, watchEmergencies } from './d'
import { clientFor, watchLoginRemoval } from './client'

// Combined adapter retained for contract tests only. Production data/index.ts
// loads one of the site-specific workspace modules below src/data/supabase/.
export function createSupabaseWorkspace(site: Site, url?: string, anonKey?: string) {
  const client = clientFor(site, url, anonKey)
  const core = supabaseA(client, site)
  const b = supabaseB(client)
  const api: Api = { ...core.api, ...b, ...supabaseC(client), ...supabaseD(client) }
  if (site !== 'admin') {
    api.admin = { ...pendingD.admin }
    api.patient.getAccessActivity = readPatientAccessActivity(client)
    const incoming = (b.patient as SupabaseBWithRecordAttachments['patient']).listIncomingReports
    if (incoming) api.patient.getOverview = createPatientOverview(api, incoming, createBookingBackend(core.bookingRpc))
  }
  return { ...core, api, watchChartSignals: site === 'portal' ? watchChartSignals(client) : undefined,
    readChartRevision: site === 'portal' ? readChartRevision(client) : undefined,
    clinicalRpc: site === 'portal' ? clinicalTransport(client) : undefined, watchEmergencies: site === "admin" ? watchEmergencies(client) : undefined, directory: site === "admin" ? directory(client) : undefined, adminQueue: site === 'admin' ? adminQueue(client) : undefined, watchLoginRemoval: (clear: () => void) => watchLoginRemoval(site, clear) }
}

export function createSupabaseApi(site: Site, url?: string, anonKey?: string): Api {
  return createSupabaseWorkspace(site, url, anonKey).api
}
