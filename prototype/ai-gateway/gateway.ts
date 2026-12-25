import { z } from 'zod'

export const tasks = ['patient_lab_explanation', 'patient_consultation_explanation', 'doctor_record_summary'] as const
export type AiTask = typeof tasks[number]
const requestSchema = z.object({
  schemaVersion: z.literal(1),
  task: z.enum(tasks),
  fixtureId: z.enum(['demo-lab', 'demo-consultation', 'demo-doctor']),
}).strict()
export type GatewayRequest = z.infer<typeof requestSchema>
const sectionKinds = ['results', 'recorded_reason', 'recorded_findings', 'recorded_plan', 'consultations', 'medication_instructions', 'allergies'] as const
type SectionKind = typeof sectionKinds[number]
export type SourceRef = Readonly<{ ref: string; section: SectionKind; missingInformation: boolean }>
export type ProviderInput = Readonly<{ task: AiTask; sources: readonly SourceRef[] }>
export interface AiProvider { generate(input: ProviderInput, signal: AbortSignal): Promise<unknown> }
export interface RateLimiter { allow(caller: string): boolean }
export type GatewayConfig = Readonly<{ enabled: boolean; provider: 'mock' | 'openai'; demoOnly: true; model?: string; apiKey?: string }>
const limitation = 'This explanation organizes information already recorded in your medical records. It does not provide a diagnosis or replace your doctor’s instructions.'
export interface GatewayResponse {
  schemaVersion: 1
  task: AiTask
  sections: Array<{ section: SectionKind; sourceReferences: string[]; missingInformation: boolean }>
  limitation: string
  generatedBy: 'mock' | 'openai' | 'fallback'
}
export const gatewayResponseSchema = z.object({
  schemaVersion: z.literal(1), task: z.enum(tasks),
  sections: z.array(z.object({
    section: z.enum(sectionKinds),
    sourceReferences: z.array(z.string().regex(/^s[1-9][0-9]?$/)).min(1).max(12),
    missingInformation: z.boolean(),
  }).strict()).min(1).max(12),
  limitation: z.literal(limitation),
  generatedBy: z.enum(['mock', 'openai', 'fallback']),
}).strict()
type GatewayFailure = 'DISABLED' | 'INVALID_REQUEST' | 'RATE_LIMITED'
export type GatewayResult = { ok: true; data: GatewayResponse } | { ok: false; code: GatewayFailure }

const fixtures: Record<GatewayRequest['fixtureId'], ProviderInput> = {
  'demo-lab': { task: 'patient_lab_explanation', sources: [{ ref: 's1', section: 'results', missingInformation: false }] },
  'demo-consultation': { task: 'patient_consultation_explanation', sources: [{ ref: 's1', section: 'recorded_reason', missingInformation: false }, { ref: 's2', section: 'recorded_findings', missingInformation: false }, { ref: 's3', section: 'recorded_plan', missingInformation: true }] },
  'demo-doctor': { task: 'doctor_record_summary', sources: [{ ref: 's1', section: 'results', missingInformation: false }, { ref: 's2', section: 'consultations', missingInformation: false }, { ref: 's3', section: 'medication_instructions', missingInformation: true }, { ref: 's4', section: 'allergies', missingInformation: true }] },
}
const planSchema = z.object({ schemaVersion: z.literal(1), task: z.enum(tasks), orderedRefs: z.array(z.string().regex(/^s[1-9][0-9]?$/)).min(1).max(12) }).strict()
export const mockProvider: AiProvider = {
  async generate(input, signal) {
    if (signal.aborted) throw new Error('UNAVAILABLE')
    return { schemaVersion: 1, task: input.task, orderedRefs: input.sources.map(source => source.ref) }
  },
}

export function readConfig(env: Record<string, string | undefined>): GatewayConfig {
  if (env.CARELINK_AI_DEMO_ONLY !== undefined && env.CARELINK_AI_DEMO_ONLY !== 'true') throw new Error('DEMO_ONLY_REQUIRED')
  const enabled = env.CARELINK_AI_ENABLED === 'true'
  const provider = env.CARELINK_AI_PROVIDER ?? 'mock'
  if (provider !== 'mock' && provider !== 'openai') throw new Error('INVALID_PROVIDER')
  if (!enabled || provider === 'mock') return { enabled, provider: 'mock', demoOnly: true }
  if (env.CARELINK_AI_ALLOW_REAL_PROVIDER_LOCAL !== 'true' || !env.OPENAI_API_KEY || !env.OPENAI_MODEL) throw new Error('LOCAL_PROVIDER_APPROVAL_REQUIRED')
  return { enabled, provider, demoOnly: true, apiKey: env.OPENAI_API_KEY, model: env.OPENAI_MODEL }
}

/** In-memory local demo only. The eventual server must inject a rate limiter
 * keyed by authenticated actor, not a browser-supplied user id. */
export function localRateLimiter(max = 5, intervalMs = 60_000): RateLimiter {
  const callers = new Map<string, { count: number; start: number }>()
  return { allow(caller) {
    const now = Date.now()
    for (const [key, entry] of callers) if (now - entry.start >= intervalMs) callers.delete(key)
    const entry = callers.get(caller)
    if (entry) { if (entry.count >= max) return false; entry.count++; return true }
    if (callers.size >= 1000) return false
    callers.set(caller, { count: 1, start: now }); return true
  } }
}

function validatePlan(raw: unknown, input: ProviderInput): string[] {
  const parsed = planSchema.safeParse(raw)
  if (!parsed.success || parsed.data.task !== input.task) throw new Error('INVALID_PLAN')
  const allowed = new Set(input.sources.map(source => source.ref))
  const refs = parsed.data.orderedRefs
  if (refs.length !== allowed.size || new Set(refs).size !== allowed.size || refs.some(ref => !allowed.has(ref))) throw new Error('INVALID_REFERENCES')
  return refs
}

function materialize(input: ProviderInput, refs: string[], generatedBy: GatewayResponse['generatedBy']): GatewayResponse {
  return gatewayResponseSchema.parse({
    schemaVersion: 1, task: input.task,
    sections: refs.map(ref => {
      const source = input.sources.find(item => item.ref === ref)!
      return { section: source.section, sourceReferences: [ref], missingInformation: source.missingInformation }
    }),
    limitation, generatedBy,
  })
}

/** Not an HTTP endpoint. Input must already be bounded request text. Only fixed
 * fictional fixtures can reach the provider. There is no live-record path. */
export function createGateway(config: GatewayConfig, provider: AiProvider = mockProvider, rateLimit = localRateLimiter(), timeoutMs = 8000) {
  return async (requestText: string, trustedLocalCaller = 'local-demo'): Promise<GatewayResult> => {
    if (!config.enabled || config.demoOnly !== true) return { ok: false, code: 'DISABLED' }
    if (typeof requestText !== 'string' || requestText.length > 1024) return { ok: false, code: 'INVALID_REQUEST' }
    let raw: unknown
    try { raw = JSON.parse(requestText) } catch { return { ok: false, code: 'INVALID_REQUEST' } }
    const parsed = requestSchema.safeParse(raw)
    if (!parsed.success) return { ok: false, code: 'INVALID_REQUEST' }
    const input = structuredClone(fixtures[parsed.data.fixtureId])
    if (input.task !== parsed.data.task) return { ok: false, code: 'INVALID_REQUEST' }
    if (!rateLimit.allow(trustedLocalCaller)) return { ok: false, code: 'RATE_LIMITED' }
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      // Provider receives only request-local section identifiers, never record text.
      const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new Error('TIMEOUT')) }, Math.min(10_000, Math.max(1, timeoutMs))) })
      const rawPlan = await Promise.race([provider.generate(structuredClone(input), controller.signal), timeout])
      return { ok: true, data: materialize(input, validatePlan(rawPlan, input), config.provider) }
    } catch {
      return { ok: true, data: materialize(input, input.sources.map(source => source.ref), 'fallback') }
    } finally { clearTimeout(timer); controller.abort() }
  }
}

async function boundedJson(response: Response): Promise<unknown> {
  if (!response.ok || !response.body) throw new Error('PROVIDER_UNAVAILABLE')
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let text = '', bytes = 0
  try {
    for (;;) {
      const chunk = await reader.read()
      if (chunk.done) break
      bytes += chunk.value.byteLength
      if (bytes > 64_000) throw new Error('PROVIDER_RESPONSE_TOO_LARGE')
      text += decoder.decode(chunk.value, { stream: true })
    }
    text += decoder.decode()
    return JSON.parse(text)
  } finally { await reader.cancel().catch(() => undefined); reader.releaseLock() }
}
const responseEnvelope = z.object({ status: z.literal('completed'), output: z.array(z.object({
  type: z.string(), content: z.array(z.object({ type: z.string(), text: z.string().max(4000).optional() })).optional(),
})).max(20) })
export function openAiProvider(config: GatewayConfig, fetcher: typeof fetch = fetch): AiProvider {
  if (!config.enabled || config.provider !== 'openai' || config.demoOnly !== true || !config.apiKey || !config.model) throw new Error('LOCAL_PROVIDER_APPROVAL_REQUIRED')
  return {
    async generate(input, signal) {
      // Even calling the adapter directly must not allow arbitrary record data.
      const known = Object.values(fixtures).find(fixture => JSON.stringify(fixture) === JSON.stringify(input))
      if (!known) throw new Error('INVALID_FIXTURE')
      const response = await fetcher('https://api.openai.com/v1/responses', {
        method: 'POST', signal,
        headers: { Authorization: `Bearer ${config.apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: config.model, store: false, max_output_tokens: 1000,
          instructions: 'Return only a plan ordering all supplied opaque source references exactly once. Do not add text, medical claims, diagnoses, instructions, or any references not supplied.',
          input: JSON.stringify(known),
          text: { format: { type: 'json_schema', name: 'carelink_source_plan', strict: true, schema: {
            type: 'object', additionalProperties: false, required: ['schemaVersion', 'task', 'orderedRefs'],
            properties: { schemaVersion: { type: 'integer', enum: [1] }, task: { type: 'string', enum: [known.task] }, orderedRefs: { type: 'array', items: { type: 'string', enum: known.sources.map(source => source.ref) } } },
          } } },
        }),
      })
      const envelope = responseEnvelope.parse(await boundedJson(response))
      const content = envelope.output.flatMap(item => item.type === 'message' ? item.content ?? [] : [])
      if (content.length !== 1 || content[0]?.type !== 'output_text' || !content[0].text) throw new Error('INVALID_PROVIDER_OUTPUT')
      return JSON.parse(content[0].text)
    },
  }
}
