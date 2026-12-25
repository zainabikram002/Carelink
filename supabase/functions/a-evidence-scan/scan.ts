// Binary-only evidence scan. The Supabase service-role bearer protects this
// internal function; Cloudmersive credentials never leave the Edge Function.
export type ScanConfig = { enabled: boolean; token: string; apiKey: string }
export type Evidence = { bytes: ArrayBuffer; mime: string; sha256: string }
export const MAX_EVIDENCE_BYTES = 3_500_000 // 3.5 MB; matches the provider's free-tier cap
const signatures = new Map([
  ['application/pdf', [37,80,68,70,45]],
  ['image/jpeg', [255,216,255]],
  ['image/png', [137,80,78,71,13,10,26,10]],
])

async function evidence(request: Request): Promise<Evidence | null> {
  const mime = request.headers.get('content-type') ?? ''
  const signature = signatures.get(mime)
  const size = Number(request.headers.get('content-length'))
  if (!signature || !Number.isSafeInteger(size) || size < 1 || size > MAX_EVIDENCE_BYTES ||
      request.headers.has('content-encoding') || !request.body) return null
  const reader = request.body.getReader()
  const buffer = new Uint8Array(size)
  let offset = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (offset + value.length > size) return null
      buffer.set(value, offset)
      offset += value.length
    }
  } finally { await reader.cancel().catch(() => {}) }
  if (offset !== size || signature.some((byte,i) => buffer[i] !== byte)) return null
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', buffer))
  return { bytes:buffer.buffer, mime, sha256:Array.from(hash,b=>b.toString(16).padStart(2,'0')).join('') }
}

export async function scanWithCloudmersive(file: Evidence, apiKey: string, send = fetch): Promise<boolean> {
  if (!apiKey.trim()) throw new Error('Cloudmersive API key unavailable')
  const extension = file.mime === 'application/pdf' ? 'pdf' : file.mime === 'image/jpeg' ? 'jpg' : 'png'
  const form = new FormData()
  form.set('inputFile', new File([file.bytes], `evidence.${extension}`, { type:file.mime }))
  const response = await send('https://api.cloudmersive.com/virus/scan/file', {
    method:'POST', redirect:'error', signal:AbortSignal.timeout(30_000),
    headers:{ Apikey:apiKey.trim() }, body:form,
  })
  const contentType = response.headers.get('content-type')?.split(';',1)[0].trim().toLowerCase()
  if (!response.ok || contentType !== 'application/json')
    throw new Error('Cloudmersive scan request failed')
  const verdict = await response.json()
  if (typeof verdict?.CleanResult !== 'boolean') throw new Error('Unexpected Cloudmersive response')
  return verdict.CleanResult === true
}

export function scanner(config: ScanConfig, inspect: (file: Evidence) => Promise<boolean>) {
  return async (request: Request) => {
    const reject = (status: number) => new Response(null, { status, headers:{'Cache-Control':'no-store'} })
    if (!config.enabled || config.token.length < 32 || request.method !== 'POST' ||
        request.headers.get('authorization') !== 'Bearer ' + config.token) return reject(403)
    try {
      const file = await evidence(request)
      if (!file) return reject(400)
      if (await inspect(file) !== true) return reject(422)
      return Response.json({ clean:true, sha256:file.sha256 }, { headers:{'Cache-Control':'no-store'} })
    } catch { return reject(503) }
  }
}

export function scanGateway(config: ScanConfig, send = fetch) {
  return scanner(config, file => scanWithCloudmersive(file, config.apiKey, send))
}
