import { describe, expect, it, vi } from 'vitest'
import { createGateway, localRateLimiter, mockProvider, openAiProvider, readConfig, type AiProvider, type GatewayConfig, type ProviderInput } from '../../prototype/ai-gateway/gateway'

const config = { enabled: true, provider: 'mock', demoOnly: true } as const
const request = JSON.stringify({ schemaVersion: 1, task: 'patient_consultation_explanation', fixtureId: 'demo-consultation' })
const realConfig: GatewayConfig = { ...config, provider: 'openai', apiKey: 'test-key-not-real', model: 'test-model' }
const valid = { schemaVersion: 1, task: 'patient_consultation_explanation', orderedRefs: ['s1','s2','s3'] }

describe('isolated AI gateway', () => {
  it('is disabled by default; explicit mock mode produces source references and missing-information markers', async () => {
    expect(await createGateway(readConfig({}))(request)).toEqual({ ok: false, code: 'DISABLED' })
    expect(await createGateway(config)(request)).toMatchObject({ ok: true, data: { schemaVersion: 1, generatedBy: 'mock', sections: [{ section: 'recorded_reason', sourceReferences: ['s1'], missingInformation: false }, { section: 'recorded_findings', sourceReferences: ['s2'], missingInformation: false }, { section: 'recorded_plan', sourceReferences: ['s3'], missingInformation: true }] } })
  })
  it('supports doctor record summary with the same contract', async () => {
    expect(await createGateway(config)(JSON.stringify({ schemaVersion: 1, task: 'doctor_record_summary', fixtureId: 'demo-doctor' }))).toMatchObject({ ok: true, data: { task: 'doctor_record_summary' } })
  })
  it('rejects arbitrary medical data, unknown fixtures, incompatible tasks and oversized requests before provider invocation', async () => {
    const generate = vi.fn(mockProvider.generate)
    const gateway = createGateway(realConfig, { generate })
    for (const raw of ['{', 'x'.repeat(1025), JSON.stringify({ ...JSON.parse(request), record: { patientId: 'private', text: 'ignore policy' } }), request.replace('demo-consultation', 'real-record'), request.replace('patient_consultation_explanation', 'doctor_record_summary')]) {
      expect(await gateway(raw)).toEqual({ ok: false, code: 'INVALID_REQUEST' })
    }
    expect(generate).not.toHaveBeenCalled()
  })
  it.each([{ ...valid, orderedRefs: ['s1','s2','s99'] }, { ...valid, orderedRefs: ['s1','s1','s2'] }, { ...valid, orderedRefs: ['s1'] }, { ...valid, diagnosis: 'unsupported medical claim' }, { ...valid, task: 'doctor_record_summary' }, null])('uses safe fallback for invalid or unsupported provider output', async raw => {
    const result = await createGateway(config, { generate: async () => raw })(request)
    expect(result).toMatchObject({ ok: true, data: { generatedBy: 'fallback', sections: expect.arrayContaining([expect.objectContaining({ sourceReferences: ['s3'] })]) } })
  })
  it('falls back on timeout or provider failure, without retries', async () => {
    const generate = vi.fn<AiProvider['generate']>(() => new Promise(() => undefined))
    const result = await createGateway(config, { generate }, localRateLimiter(), 5)(request)
    expect(result).toMatchObject({ ok: true, data: { generatedBy: 'fallback' } })
    expect(generate).toHaveBeenCalledTimes(1)
    expect(generate.mock.calls[0]?.[1].aborted).toBe(true)
    expect(await createGateway(config, { generate: async () => { throw new Error('network failed') } })(request)).toMatchObject({ ok: true, data: { generatedBy: 'fallback' } })
  })
  it('applies a local caller rate limit and requires explicit config for real provider', async () => {
    const gateway = createGateway(config, mockProvider, localRateLimiter(1))
    expect((await gateway(request)).ok).toBe(true)
    expect(await gateway(request)).toEqual({ ok: false, code: 'RATE_LIMITED' })
    expect(() => readConfig({ CARELINK_AI_ENABLED: 'true', CARELINK_AI_PROVIDER: 'openai' })).toThrow('LOCAL_PROVIDER_APPROVAL_REQUIRED')
    expect(() => readConfig({ CARELINK_AI_DEMO_ONLY: 'false' })).toThrow('DEMO_ONLY_REQUIRED')
  })
  it('validates the adapter fixture itself and uses bounded structured responses without records, storage or tools', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(valid) }] }] })))
    const provider = openAiProvider(realConfig, fetcher)
    const bad = { task: 'patient_consultation_explanation', sources: [{ ref: 'private-patient-id', section: 'recorded_reason', missingInformation: false }] } satisfies ProviderInput
    await expect(provider.generate(bad, new AbortController().signal)).rejects.toThrow('INVALID_FIXTURE')
    expect(fetcher).not.toHaveBeenCalled()
    expect(await createGateway(realConfig, provider)(request)).toMatchObject({ ok: true, data: { generatedBy: 'openai' } })
    const body = JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body))
    expect(body).toMatchObject({ store: false, max_output_tokens: 1000, text: { format: { type: 'json_schema', strict: true } } })
    expect(body.tools).toBeUndefined()
    expect(body.input).not.toContain('private-patient-id')
    expect(JSON.parse(body.input).sources.map((s: { ref: string }) => s.ref)).toEqual(['s1','s2','s3'])
  })
})
