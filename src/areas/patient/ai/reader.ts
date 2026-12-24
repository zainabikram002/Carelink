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

// Only missing structured lab results may be supplemented in the explainer.
// Re-read the authorized record before and after local or provider work.
async function missingLabInsight(recordId: UUID) {
  if (!patientInsightsAvailable()) throw new InsightAccessError('EXPLANATION_UNAVAILABLE')
  const result = await loadAuthorizedInsight({ session: () => api.auth.getSession(), profile: patientService.profile, record: patientService.record }, recordId, 'patient_lab_explanation')
  if (result.task !== 'patient_lab_explanation' || result.rows.length !== 0) throw new InsightAccessError('EXPLANATION_UNAVAILABLE')
  return result
}

export async function readAttachedLabPdf(recordId: UUID, signal?: AbortSignal) {
  const first = await missingLabInsight(recordId)
  const attachments = (await patientService.recordAttachments(recordId)).filter(item => item.mimeType === 'application/pdf')
  if (attachments.length !== 1) throw new Error('PDF_ATTACHMENT_COUNT')
  const attachment = attachments[0]!
  const { url } = await patientService.signedFileUrl(attachment.id)
  const { downloadAuthorizedPdf } = await import('./pdf-lab-attachment')
  const file = await downloadAuthorizedPdf(url, attachment.fileBytes, import.meta.env.VITE_SUPABASE_URL ?? '', fetch, signal)
  const { readPdfLabText } = await import('./pdf-lab-text')
  const text = await readPdfLabText(file, signal)
  if (JSON.stringify(first) !== JSON.stringify(await missingLabInsight(recordId))) throw new InsightAccessError('FORBIDDEN')
  return text
}

export async function explainReviewedLabPdf(recordId: UUID, drafts: readonly import('./pdf-lab-rows').PdfLabDraft[]) {
  const { validPdfLabDrafts } = await import('./pdf-lab-rows')
  const { laboratoryRows } = await import('./lab')
  if (!validPdfLabDrafts(drafts)) throw new InsightAccessError('EXPLANATION_UNAVAILABLE')
  const first = await missingLabInsight(recordId)
  // Plain reference text remains plain text: the existing comparison engine
  // never assumes numerical bounds, units or inclusivity from a PDF range.
  const reviewed = { ...first, ...laboratoryRows({ results: drafts }) }
  const organized = isPatientMockMode() && !demoGatewayUrl()
    ? { insight: reviewed, plan: { generatedBy: 'mock' as OrganizationSource } }
    : await organizePatientInsight(reviewed, isPatientMockMode() ? undefined : organizeHostedReferences)
  if (JSON.stringify(first) !== JSON.stringify(await missingLabInsight(recordId))) throw new InsightAccessError('FORBIDDEN')
  return { ...organized.insight, organizationSource: organized.plan.generatedBy }
}
