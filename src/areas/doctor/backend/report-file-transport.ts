import type { ReportAttachmentTransport } from './report-file-port'
import type { GetClient } from '../../../data'

type SignedResponse = { url: string; expiresAt: string }

function signedResponse(value: unknown): SignedResponse {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Report download unavailable.')
  }
  const result = value as Record<string, unknown>
  if (typeof result.url !== 'string' || !result.url.startsWith('https://') ||
      typeof result.expiresAt !== 'string' || !Number.isFinite(Date.parse(result.expiresAt))) {
    throw new Error('Report download unavailable.')
  }
  return { url: result.url, expiresAt: result.expiresAt }
}

/** Uses the portal's authenticated Supabase client for both scoped RPCs and Edge invocation. */
export function createDoctorReportAttachmentTransport(getClient: GetClient): ReportAttachmentTransport {
  return {
    async listAuthorizedAttachments(scope) {
      const { data, error } = await getClient().rpc('b_list_authorized_report_attachments', {
        p_patient_id: scope.patientId,
        p_session_id: scope.sessionId,
        p_workplace_id: scope.workplaceId,
        p_record_id: scope.recordId,
      })
      if (error) throw new Error('Report attachments unavailable.')
      return data
    },
    async getSignedFileUrl(attachmentId, scope) {
      if (!attachmentId || !scope.sessionId || !scope.workplaceId) {
        throw new Error('Report download unavailable.')
      }
      const { data, error } = await getClient().functions.invoke('b-report-download', {
        body: {
          attachmentId,
          sessionId: scope.sessionId,
          workplaceId: scope.workplaceId,
        },
        headers: { 'Content-Type': 'application/json' },
      })
      if (error) throw new Error('Report download unavailable.')
      return signedResponse(data)
    },
  }
}
