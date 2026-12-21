import { api } from '../../../data'
import type { UUID } from '../../../contract/types'
import { isPatientMockMode, patientService } from '../service'
import { InsightAccessError, loadAuthorizedInsight, type PatientTask } from './insights'

/** Preview only. Never transmits medical records to any AI service. */
export function patientInsightsAvailable() {
  return import.meta.env.DEV && isPatientMockMode()
}
export async function explainSelectedRecord(recordId: UUID, task: PatientTask) {
  if (!patientInsightsAvailable()) throw new InsightAccessError('EXPLANATION_UNAVAILABLE')
  return loadAuthorizedInsight({
    session: () => api.auth.getSession(), profile: patientService.profile, record: patientService.record,
  }, recordId, task)
}
