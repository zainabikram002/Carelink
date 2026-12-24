import { hospitalEmergencies } from './a-hospital-emergencies'
import type { Api } from '../../contract/api'
import { pendingB, pendingC } from '../pending'
import { supabaseA } from './a'
import { clientFor, watchLoginRemoval } from './client'
import { adminQueue, directory, supabaseD, watchEmergencies } from './d'

export function createAdminWorkspace(url?: string, anonKey?: string) {
  const site = 'admin' as const
  const client = clientFor(site, url, anonKey)
  const core = supabaseA(client, site)
  const api: Api = { ...core.api, ...pendingB, ...pendingC, ...supabaseD(client) }
  return {
    ...core,
    api,
    preEnrollmentPhoneAuth: undefined,
    createControlledPatientEnrollment: undefined,
    createDoctorPasswordRecovery: undefined,
    doctorEnrollment: undefined,
    continuePatientEnrollment: undefined,
    getPatientEnrollmentIdentity: undefined,
    hospitalEmergencyUpdates: hospitalEmergencies(client, site, core.api.auth),
    emergencyReads: undefined,
    watchChartSignals: undefined,
    readChartRevision: undefined,
    clinicalRpc: undefined,
    aiPresentationOrder: undefined,
    doctorReportTransport: undefined,
    watchEmergencies: watchEmergencies(client),
    directory: directory(client),
    adminQueue: adminQueue(client),
    watchLoginRemoval: (clear: () => void) => watchLoginRemoval(site, clear),
  }
}
