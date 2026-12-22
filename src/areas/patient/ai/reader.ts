import { api } from '../../../data'
import type { UUID } from '../../../contract/types'
import { isPatientMockMode, patientService } from '../service'
import { demoGatewayUrl, type OrganizationSource } from '../../ai-insights/client'
import { hostedAiAvailable, organizeHostedReferences } from '../../ai-insights/hosted-client'
import { organizePatientInsight } from './organization'
import { InsightAccessError, loadAuthorizedInsight, type PatientTask } from './insights'

/** Preview only. The optional gateway receives categorical reference labels, never medical records. */
export function patientInsightsAvailable() {
  return (import.meta.env.DEV && isPatientMockMode()) || (!isPatientMockMode() && hostedAiAvailable())
}
export async function explainSelectedRecord(recordId: UUID, task: PatientTask) {
  if (!patientInsightsAvailable()) throw new InsightAccessError('EXPLANATION_UNAVAILABLE')
  const reader = {
    session: () => api.auth.getSession(), profile: patientService.profile, record: patientService.record,
  }
  const first = await loadAuthorizedInsight(reader, recordId, task)
  if (isPatientMockMode() && !demoGatewayUrl()) return { ...first, organizationSource: 'mock' as OrganizationSource }
  const organized = await organizePatientInsight(first, isPatientMockMode() ? undefined : organizeHostedReferences)
  // A provider round trip cannot outlive the authorized record or its contents.
  const final = await loadAuthorizedInsight(reader, recordId, task)
  if (JSON.stringify(first) !== JSON.stringify(final)) throw new InsightAccessError('FORBIDDEN')
  return { ...organized.insight, organizationSource: organized.plan.generatedBy }
}
