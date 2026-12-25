import { z } from 'zod'
import inputs from '../../docs/review/fictional-consent-v3/patient-publication.json'
import terms from '../../docs/review/fictional-consent-v3/terms.txt?raw'
import privacy from '../../docs/review/fictional-consent-v3/privacy.txt?raw'
import emergency from '../../docs/review/fictional-consent-v3/emergency.txt?raw'
import type { Policy } from './d-admin'

const texts = { terms, privacy, emergency }
const input = z.object({
  kind: z.literal('policy_version'),
  policyType: z.enum(['terms','privacy','emergency']),
  version: z.string().min(1),
  expectedVersion: z.null(),
  contentSha256: z.string().regex(/^[a-f0-9]{64}$/),
  reason: z.literal('Initial fictional patient enrollment policy publication'),
}).strict()

export async function reviewedPolicies() {
  const operations = z.array(input).length(3).parse(inputs)
  return Promise.all(operations.map(async (operation, i) => {
    const text = texts[operation.policyType]
    const bytes = new TextEncoder().encode(text)
    const digest = await crypto.subtle.digest('SHA-256', bytes)
    const hex = Array.from(new Uint8Array(digest), b=>b.toString(16).padStart(2,'0')).join('')
    if (Object.keys(texts)[i] !== operation.policyType || hex !== operation.contentSha256)
      throw new Error('Policy package mismatch')
    return { operation, text }
  }))
}

// Only an exact prefix of the reviewed releases can be resumed.
export function nextPolicy(rows: Policy[], reviewed: Awaited<ReturnType<typeof reviewedPolicies>>) {
  for (const {operation} of reviewed.slice(0, rows.length)) {
    const row = rows.find(r=>r.policyType === operation.policyType)
    if (row?.version !== operation.version || row.contentSha256 !== operation.contentSha256)
      return 'conflict'
  }
  return reviewed[rows.length]
}
