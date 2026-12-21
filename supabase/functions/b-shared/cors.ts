export function parseAllowedOrigins(value: string): Set<string> {
  const origins = new Set<string>()
  for (const entry of value.split(',')) {
    const candidate = entry.trim()
    if (!candidate) continue
    try {
      const parsed = new URL(candidate)
      if ((parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
          parsed.origin === candidate && !parsed.username && !parsed.password) {
        origins.add(parsed.origin)
      }
    } catch {
      // Invalid, wildcard, path-bearing and opaque entries are ignored (fail closed).
    }
  }
  return origins
}

export function corsHeadersFor(origin: string | null, allowedOrigins: ReadonlySet<string>): Headers | null {
  const headers = new Headers({ Vary: 'Origin' })
  if (origin === null) return headers
  if (!allowedOrigins.has(origin)) return null
  headers.set('Access-Control-Allow-Origin', origin)
  return headers
}

export function preflightResponse(request: Request, allowedOrigins: ReadonlySet<string>): Response | null {
  if (request.method !== 'OPTIONS') return null
  const origin = request.headers.get('origin')
  const headers = corsHeadersFor(origin, allowedOrigins)
  const requestedMethod = request.headers.get('access-control-request-method')?.toUpperCase()
  const allowedHeaders = new Set(['authorization', 'apikey', 'content-type', 'x-client-info'])
  const requestedHeaders = (request.headers.get('access-control-request-headers') ?? '')
    .split(',').map(header => header.trim().toLowerCase()).filter(Boolean)
  if (!origin || !headers || requestedMethod !== 'POST' || requestedHeaders.some(header => !allowedHeaders.has(header))) {
    return new Response(null, { status: 403, headers: { Vary: 'Origin' } })
  }
  headers.set('Access-Control-Allow-Methods', 'POST, OPTIONS')
  headers.set('Access-Control-Allow-Headers', 'authorization, apikey, content-type, x-client-info')
  headers.set('Access-Control-Max-Age', '600')
  return new Response(null, { status: 204, headers })
}

export function corsJson(
  request: Request,
  allowedOrigins: ReadonlySet<string>,
  body: unknown,
  status = 200,
): Response {
  const headers = corsHeadersFor(request.headers.get('origin'), allowedOrigins)
  if (!headers) return Response.json({ error: 'Origin is not allowed.' }, { status: 403, headers: { Vary: 'Origin' } })
  headers.set('Content-Type', 'application/json; charset=utf-8')
  return new Response(JSON.stringify(body), { status, headers })
}

export function corsText(
  request: Request,
  allowedOrigins: ReadonlySet<string>,
  body: string,
  status: number,
): Response {
  const headers = corsHeadersFor(request.headers.get('origin'), allowedOrigins)
  if (!headers) return new Response('Origin is not allowed.', { status: 403, headers: { Vary: 'Origin' } })
  return new Response(body, { status, headers })
}
