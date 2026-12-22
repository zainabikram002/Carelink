// Binary only. Both the Edge and the private engine check independent credentials,
// size, type and the SHA-256 of the exact bytes. No file names or user metadata.
export type ScanConfig = { enabled: boolean; token: string }
export type Evidence = { bytes: ArrayBuffer; mime: string; sha256: string }
const limit = 10 * 1024 * 1024
const signatures = new Map([
  ['application/pdf', [37,80,68,70,45]],
  ['image/jpeg', [255,216,255]],
  ['image/png', [137,80,78,71,13,10,26,10]],
])

async function evidence(request: Request): Promise<Evidence | null> {
  const mime = request.headers.get('content-type') ?? ''
  const signature = signatures.get(mime)
  const size = Number(request.headers.get('content-length'))
  if (!signature || !Number.isSafeInteger(size) || size < 1 || size > limit ||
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

export function scanGateway(config: ScanConfig & { endpoint: string; workerToken: string; limitBytes: () => Promise<number> }, send = fetch) {
  return scanner(config, async file => {
    const endpoint = new URL(config.endpoint)
    if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.search ||
        endpoint.hash || config.workerToken.length < 32 || config.workerToken === config.token) return false
    const maximum = await config.limitBytes()
    if (!Number.isSafeInteger(maximum) || maximum > limit || maximum < file.bytes.byteLength) return false
    const response = await send(endpoint, {
      method:'POST', redirect:'error', signal:AbortSignal.timeout(15000),
      headers:{ authorization:'Bearer ' + config.workerToken, 'Content-Type':file.mime },
      body:file.bytes,
    })
    if (response.status !== 200 || !response.headers.get('content-type')?.startsWith('application/json')) return false
    const verdict = await response.json()
    return verdict?.clean === true && verdict.sha256 === file.sha256
  })
}
