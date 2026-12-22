import { describe, expect, it, vi } from 'vitest'
import type { GetClient } from '../../src/data/supabase/client'
import { createSupabaseB, supabaseB } from '../../src/data/supabase/b'
import { liveLabLastFourUnavailableMessage } from '../../src/data/b-lab-verification'
import { AdapterPendingError } from '../../src/data/pending'

describe('Module B Supabase adapter', () => {
  it('enables implemented B endpoints in the shared adapter dispatcher', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: { id: 'patient-1', carelinkId: 'CL-42' }, error: null })
    const adapter = supabaseB((() => ({ rpc })) as unknown as GetClient)

    await expect(adapter.patient.getProfile()).resolves.toMatchObject({ carelinkId: 'CL-42' })
    expect(rpc).toHaveBeenCalledWith('b_get_my_profile', undefined)
  })

  it('sends patient decisions through the B storage orchestration Edge Function', async () => {
    const invoke = vi.fn().mockResolvedValue({
      data: { id: 'submission-1', status: 'accepted', submittedAt: '2026-12-19T10:00:00Z' },
      error: null,
    })
    const adapter = createSupabaseB((() => ({ functions: { invoke } })) as unknown as GetClient)

    await expect(adapter.lab.decideLabSubmission('submission-1', 'accept')).resolves.toEqual({
      id: 'submission-1', status: 'accepted', submittedAt: '2026-12-19T10:00:00Z',
    })
    expect(invoke).toHaveBeenCalledWith('b-lab-decision', {
      body: JSON.stringify({ id: 'submission-1', decision: 'accept', reason: null }),
      headers: { 'Content-Type': 'application/json' },
    })
  })

  it('sends decline decisions and their reason through the authenticated Edge Function', async () => {
    const invoke = vi.fn().mockResolvedValue({
      data: { id: 'submission-1', status: 'declined', submittedAt: '2026-12-19T10:00:00Z' },
      error: null,
    })
    const adapter = createSupabaseB((() => ({ functions: { invoke } })) as unknown as GetClient)

    await expect(adapter.lab.decideLabSubmission('submission-1', 'decline', 'Incorrect patient')).resolves.toMatchObject({
      status: 'declined',
    })
    expect(invoke).toHaveBeenCalledWith('b-lab-decision', {
      body: JSON.stringify({ id: 'submission-1', decision: 'decline', reason: 'Incorrect patient' }),
      headers: { 'Content-Type': 'application/json' },
    })
  })

  it('loads patient report inbox and laboratory-owned history through scoped RPCs', async () => {
    const inbox = [{
      id: 'submission-1', status: 'pending_patient', attachments: [
        { id: 'attachment-1', mimeType: 'application/pdf', fileBytes: 42 },
      ],
    }]
    const rpc = vi.fn()
      .mockResolvedValueOnce({ data: inbox, error: null })
      .mockResolvedValueOnce({ data: [], error: null })
    const adapter = createSupabaseB((() => ({ rpc })) as unknown as GetClient)

    await expect(adapter.patient.listIncomingReports()).resolves.toEqual(inbox)
    await expect(adapter.lab.listOwnSubmissions()).resolves.toEqual([])
    expect(rpc.mock.calls.map(([name]) => name)).toEqual(['b_list_my_lab_inbox', 'b_list_my_lab_submissions'])
  })

  it('loads patient filter options and the active laboratory profile through B-scoped RPCs', async () => {
    const options = { doctors: [], hospitals: [], labs: [], episodes: [], bodyRegions: [] }
    const rpc = vi.fn()
      .mockResolvedValueOnce({ data: options, error: null })
      .mockResolvedValueOnce({ data: { name: 'City Lab', location: null }, error: null })
    const adapter = createSupabaseB((() => ({ rpc })) as unknown as GetClient)

    await expect(adapter.records.listTimelineFilterOptions()).resolves.toEqual(options)
    await expect(adapter.lab.getWorkspace()).resolves.toEqual({ name: 'City Lab', location: null })
    expect(rpc.mock.calls.map(([name]) => name)).toEqual([
      'b_list_my_timeline_filter_options', 'b_get_my_lab_workspace',
    ])
  })

  it('requires a matched identity response and preserves server failure codes', async () => {
    const rpc = vi.fn()
      .mockResolvedValueOnce({ data: { matched: true, maskedName: 'Amina Y.', age: 28 }, error: null })
      .mockResolvedValueOnce({ data: { matched: false, error: 'RATE_LIMITED' }, error: null })
    const adapter = createSupabaseB((() => ({ rpc })) as unknown as GetClient)

    await expect(adapter.lab.labVerifyPatient('CL-42', '1998-05-14')).resolves.toEqual({ maskedName: 'Amina Y.', age: 28 })
    await expect(adapter.lab.labVerifyPatient('CL-42', '1998-05-14')).rejects.toThrow('RATE_LIMITED')
    expect(rpc).toHaveBeenCalledWith('b_lab_verify_patient', {
      p_carelink_id: 'CL-42', p_confirmation: '1998-05-14',
    })
  })

  it('fails closed on incomplete live identity-verification responses', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: { matched: true, maskedName: '', age: null }, error: null })
    const adapter = createSupabaseB((() => ({ rpc })) as unknown as GetClient)

    await expect(adapter.lab.labVerifyPatient('CL-42', '1998-05-14')).rejects.toThrow('IDENTITY_MISMATCH')
  })

  it('blocks live last-four verification before the RPC until the trusted identity service is available', async () => {
    const rpc = vi.fn()
    const adapter = createSupabaseB((() => ({ rpc })) as unknown as GetClient)

    await expect(adapter.lab.labVerifyPatient('CL-42', '7319')).rejects.toThrow(liveLabLastFourUnavailableMessage)
    expect(rpc).not.toHaveBeenCalled()
  })

  it('submits the private laboratory form and surfaces a duplicate handshake', async () => {
    const file = new File(['%PDF-1.7'], 'report.pdf', { type: 'application/pdf' })
    const invoke = vi.fn()
      .mockResolvedValueOnce({ data: { duplicate: true }, error: null })
      .mockResolvedValueOnce({ data: { id: 'submission-1', status: 'pending_patient', submittedAt: '2026-12-19T10:00:00Z' }, error: null })
    const adapter = createSupabaseB((() => ({ functions: { invoke } })) as unknown as GetClient)
    const payload = { carelinkId: 'CL-42', testName: 'CBC', testDate: '2026-12-19', type: 'lab' as const, notes: '', file }

    await expect(adapter.lab.submitWithDuplicateConfirmation(payload, false)).rejects.toThrow('B_DUPLICATE_REPORT')
    await expect(adapter.lab.submitWithDuplicateConfirmation(payload, true)).resolves.toMatchObject({ status: 'pending_patient' })
    const firstForm = invoke.mock.calls[0]![1].body as FormData
    expect(invoke.mock.calls.map(([name]) => name)).toEqual(['b-lab-submit', 'b-lab-submit'])
    expect(firstForm.get('file')).toBe(file)
    expect(firstForm.get('duplicateConfirmed')).toBe('false')
    expect((invoke.mock.calls[1]![1].body as FormData).get('duplicateConfirmed')).toBe('true')
  })

  it('cancels only by calling the B-owned cancellation RPC', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: null, error: null })
    const adapter = createSupabaseB((() => ({ rpc })) as unknown as GetClient)

    await expect(adapter.lab.cancelLabSubmission('submission-1')).resolves.toBeUndefined()
    expect(rpc).toHaveBeenCalledWith('b_cancel_my_lab_submission', { p_id: 'submission-1' })
  })

  it('surfaces server authorization and integration failures', async () => {
    const invoke = vi.fn().mockResolvedValue({ data: null, error: { message: 'AUDIT_OR_NOTIFICATION_SERVICE_UNAVAILABLE' } })
    const adapter = createSupabaseB((() => ({ functions: { invoke } })) as unknown as GetClient)

    await expect(adapter.lab.decideLabSubmission('submission-1', 'decline', 'Incorrect patient'))
      .rejects.toThrow('AUDIT_OR_NOTIFICATION_SERVICE_UNAVAILABLE')
  })

  it('rejects malformed RPC responses instead of claiming a decision succeeded', async () => {
    const invoke = vi.fn().mockResolvedValue({ data: { id: 'submission-1' }, error: null })
    const adapter = createSupabaseB((() => ({ functions: { invoke } })) as unknown as GetClient)

    await expect(adapter.lab.decideLabSubmission('submission-1', 'accept'))
      .rejects.toThrow('invalid response')
  })

  it('routes profile and health operations through self-scoped B RPCs', async () => {
    const rpc = vi.fn()
      .mockResolvedValueOnce({ data: { id: 'patient-1', carelinkId: 'CL-42' }, error: null })
      .mockResolvedValueOnce({ data: { bloodGroup: 'O-negative', allergies: [] }, error: null })
      .mockResolvedValueOnce({ data: { bloodGroup: 'A-positive', allergies: [] }, error: null })
    const adapter = createSupabaseB((() => ({ rpc })) as unknown as GetClient)

    await expect(adapter.patient.getProfile()).resolves.toMatchObject({ carelinkId: 'CL-42' })
    await expect(adapter.patient.getHealthProfile()).resolves.toMatchObject({ bloodGroup: 'O-negative' })
    await expect(adapter.patient.upsertEmergencyProfile({
      bloodGroup: 'A-positive', allergies: [], chronicConditions: [], medications: [], devices: [],
      organDonor: false, emergencyContact: { name: 'Demo', relation: 'sibling', phone: '000' },
    })).resolves.toMatchObject({ bloodGroup: 'A-positive' })
    expect(rpc.mock.calls.map(([name]) => name)).toEqual([
      'b_get_my_profile', 'b_get_my_health_profile', 'b_upsert_my_health_profile',
    ])
  })

  it('keeps live patient signup pending until an approved Auth registration bridge exists', async () => {
    const payload = {
      fullName: 'Amina Yusuf', dateOfBirth: '1998-05-14', gender: 'female' as const,
      identityType: 'cnic' as const, identityNumber: 'DEMO-ID', phone: '+923001234567',
      email: 'amina@example.test', password: 'demo-only-password', address: 'Demo Road',
      emergencyContact: { name: 'Sam Yusuf', relation: 'Sibling', phone: '+923001234568' },
      consents: { terms: true as const, privacy: true as const, emergency: true as const },
    }
    const rpc = vi.fn().mockResolvedValueOnce({ data: null, error: null })
    const adapter = createSupabaseB((() => ({ rpc })) as unknown as GetClient)

    await expect(adapter.patient.registerPatient(payload)).rejects.toBeInstanceOf(AdapterPendingError)
    await expect(adapter.patient.transitionMinorToAdult('patient-1')).resolves.toBeUndefined()
    expect(rpc.mock.calls).toEqual([['transition_minor_to_adult', { p_patient_id: 'patient-1' }]])
  })

  it('sends a profile update without an unchanged email field', async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: { id: 'patient-1', carelinkId: 'CL-42', fullName: 'Amina Y.', email: 'amina@example.test' },
      error: null,
    })
    const adapter = createSupabaseB((() => ({ rpc })) as unknown as GetClient)

    await adapter.patient.updateProfile({ fullName: 'Amina Y.', phone: '03000000000', address: 'Lahore' })

    expect(rpc).toHaveBeenCalledWith('b_update_my_profile', {
      p_fields: { fullName: 'Amina Y.', phone: '03000000000', address: 'Lahore' },
    })
  })

  it('passes timeline filters and pagination to the patient-scoped query', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: { items: [], total: 0 }, error: null })
    const adapter = createSupabaseB((() => ({ rpc })) as unknown as GetClient)
    const filters = { type: 'lab' as const, from: '2026-01-01', to: '2026-12-31' }

    await expect(adapter.records.listTimeline(filters, 3)).resolves.toEqual({ items: [], total: 0 })
    expect(rpc).toHaveBeenCalledWith('b_list_my_timeline', { p_filters: filters, p_page: 3 })
  })

  it('uses the approved scoped B record RPCs for doctor record writes and timeline reads', async () => {
    const rpc = vi.fn()
      .mockResolvedValueOnce({ data: { id: 'record-1' }, error: null })
      .mockResolvedValueOnce({ data: { items: [], total: 0 }, error: null })
    const adapter = createSupabaseB((() => ({ rpc })) as unknown as GetClient)
    const patientId = 'patient-1'
    const context = { type: 'hospital' as const, id: 'hospital-1' }
    const payload = { date: '2026-12-20', chiefComplaint: 'Fictional check', findings: '', examination: '', assessment: '', plan: '' }
    const filters = { type: 'consultation' as const }

    await expect(adapter.records.createMedicalRecord(patientId, 'consultation', payload, context)).resolves.toEqual({ id: 'record-1' })
    await expect(adapter.records.listDoctorTimeline(patientId, filters, 2)).resolves.toEqual({ items: [], total: 0 })
    expect(rpc.mock.calls).toEqual([
      ['create_medical_record', { patient_id: patientId, type: 'consultation', payload, ctx: context }],
      ['b_list_doctor_timeline', { p_patient_id: patientId, p_filters: filters, p_page: 2 }],
    ])
  })

  it('looks up B-owned attachment IDs through the patient-scoped RPC', async () => {
    const attachments = [{ id: 'attachment-1', mimeType: 'application/pdf', fileBytes: 12 }]
    const rpc = vi.fn().mockResolvedValue({ data: attachments, error: null })
    const adapter = createSupabaseB((() => ({ rpc })) as unknown as GetClient)

    await expect(adapter.records.listAttachments('record-1')).resolves.toEqual(attachments)
    expect(rpc).toHaveBeenCalledWith('b_list_my_record_attachments', { p_record_id: 'record-1' })
  })

  it('does not hide mutation failures and maps correction requests to the B endpoint', async () => {
    const rpc = vi.fn()
      .mockResolvedValueOnce({ data: null, error: { message: 'AUDIT_SERVICE_UNAVAILABLE' } })
      .mockResolvedValueOnce({ data: { id: 'correction-1', status: 'pending' }, error: null })
    const adapter = createSupabaseB((() => ({ rpc })) as unknown as GetClient)

    await expect(adapter.records.setRecordVisibility('record-1', 'shared'))
      .rejects.toThrow('AUDIT_SERVICE_UNAVAILABLE')
    await expect(adapter.records.submitCorrectionRequest('record-1', { title: 'Corrected' }))
      .resolves.toEqual({ id: 'correction-1', status: 'pending' })
    expect(rpc).toHaveBeenLastCalledWith('b_submit_my_correction_request', {
      p_record_id: 'record-1', p_payload: { title: 'Corrected' },
    })
  })

  it('uses authenticated B Edge Functions for private download and external upload', async () => {
    const file = new File(['%PDF-1.7'], 'report.pdf', { type: 'application/pdf' })
    const invoke = vi.fn()
      .mockResolvedValueOnce({ data: { url: 'https://private.example/signed', expiresAt: '2026-12-19T10:01:00Z' }, error: null })
      .mockResolvedValueOnce({ data: { id: 'record-1' }, error: null })
    const adapter = createSupabaseB((() => ({ functions: { invoke } })) as unknown as GetClient)

    await expect(adapter.records.getSignedFileUrl('attachment-1')).resolves.toMatchObject({
      url: 'https://private.example/signed',
    })
    await expect(adapter.records.uploadExternal({
      testName: 'CBC', testDate: '2026-12-19', file,
      title: 'Blood test', labName: 'External laboratory', description: 'Patient provided',
    })).resolves.toEqual({ id: 'record-1' })
    expect(invoke.mock.calls[0]).toEqual(['b-report-download', {
      body: JSON.stringify({ attachmentId: 'attachment-1' }),
      headers: { 'Content-Type': 'application/json' },
    }])
    const form = invoke.mock.calls[1]![1].body as FormData
    expect(invoke.mock.calls[1]![0]).toBe('b-external-upload')
    expect(form.get('file')).toBe(file)
    expect(form.get('testName')).toBe('CBC')
  })
})
