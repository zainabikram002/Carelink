import type { ModuleB } from '../../contract/api'
import type {
  Entity, Fields, HealthProfile, LabSubmission, MedicalRecord, PatientProfile, TimelineFilters, TimelineItem, UtcTimestamp, UUID,
} from '../../contract/types'
import type { PatientRecordAttachment } from '../b-mock'
import type { SupabaseAdapter } from './client'
import { pendingB } from '../pending'

export const supabaseB: SupabaseAdapter<ModuleB> = () => {
  return {
    patient: { ...pendingB.patient },
    records: { ...pendingB.records },
    lab: { ...pendingB.lab },
  }
}

export type SupabaseBWithRecordAttachments = ModuleB & {
  records: ModuleB['records'] & {
    listAttachments: (recordId: UUID) => Promise<PatientRecordAttachment[]>
  }
}

/** Build the B adapter with a caller-owned Supabase client. Only B RPCs that
 * exist in the B migration are enabled here; all other contract methods remain
 * explicitly pending until their secure B endpoints are implemented. */
export function createSupabaseB(getClient: Parameters<SupabaseAdapter<ModuleB>>[0]): SupabaseBWithRecordAttachments {
  const base = supabaseB(getClient)
  async function call<T>(name: string, args?: Record<string, unknown>): Promise<T> {
    const { data, error } = await getClient().rpc(name, args)
    if (error) throw new Error(`B ${name} failed: ${error.message}`)
    if (data === null) throw new Error(`B ${name} returned no data.`)
    return data as T
  }
  async function command(name: string, args?: Record<string, unknown>): Promise<void> {
    const { error } = await getClient().rpc(name, args)
    if (error) throw new Error(`B ${name} failed: ${error.message}`)
  }
  async function edge<T>(name: string, body: BodyInit, headers?: Record<string, string>): Promise<T> {
    const { data, error } = await getClient().functions.invoke(name, { body, headers })
    if (error) throw new Error(`B ${name} failed: ${error.message}`)
    if (data === null) throw new Error(`B ${name} returned no data.`)
    return data as T
  }
  return {
    ...base,
    patient: {
      ...base.patient,
      getProfile: () => call<PatientProfile>('b_get_my_profile'),
      updateProfile: fields => call<PatientProfile>('b_update_my_profile', { p_fields: fields }),
      getHealthProfile: () => call<HealthProfile>('b_get_my_health_profile'),
      upsertEmergencyProfile: payload => call<HealthProfile>('b_upsert_my_health_profile', { p_profile: payload }),
    },
    records: {
      ...base.records,
      listTimeline: (filters: TimelineFilters, page: number) => call<{ items: TimelineItem[]; total: number }>(
        'b_list_my_timeline', { p_filters: filters, p_page: page },
      ),
      getRecord: id => call<MedicalRecord>('b_get_my_record', { p_id: id }),
      listAttachments: async recordId => call<PatientRecordAttachment[]>('b_list_my_record_attachments', { p_record_id: recordId }),
      getSignedFileUrl: attachmentId => edge<{ url: string; expiresAt: UtcTimestamp }>(
        'b-report-download', JSON.stringify({ attachmentId }), { 'Content-Type': 'application/json' },
      ),
      uploadExternal: payload => {
        const body = new FormData()
        body.set('file', payload.file)
        body.set('title', payload.title)
        body.set('labName', payload.labName)
        body.set('description', payload.description)
        body.set('testName', payload.testName)
        body.set('testDate', payload.testDate)
        return edge<Entity>('b-external-upload', body)
      },
      setRecordVisibility: async (id, visibility) => {
        await command('b_set_my_record_visibility', { p_id: id, p_visibility: visibility })
      },
      quarantineRecord: async (id, reason) => {
        await command('b_quarantine_my_record', { p_id: id, p_reason: reason })
      },
      submitCorrectionRequest: (recordId, payload: Fields) => call('b_submit_my_correction_request', {
        p_record_id: recordId, p_payload: payload,
      }),
    },
    lab: {
      ...base.lab,
      decideLabSubmission: async (id, decision, reason) => {
        const { data, error } = await getClient().rpc('b_decide_lab_submission', {
          p_id: id,
          p_decision: decision,
          p_reason: reason ?? null,
        })
        if (error) throw new Error(`B report decision failed: ${error.message}`)
        if (!data || typeof data !== 'object' || !('id' in data) || !('status' in data) || !('submittedAt' in data)) {
          throw new Error('B report decision returned an invalid response.')
        }
        return data as unknown as LabSubmission
      },
    },
  }
}
