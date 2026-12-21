import { describe, expect, it } from 'vitest'
import { corsHeadersFor, parseAllowedOrigins, preflightResponse } from '../../supabase/functions/b-shared/cors'

describe('B Edge Function CORS policy', () => {
  const origins = parseAllowedOrigins('https://portal.carelink.example,http://localhost:5173, https://evil.example/path, *')

  it('allows only exact configured HTTP(S) origins', () => {
    expect(corsHeadersFor('https://portal.carelink.example', origins)?.get('access-control-allow-origin'))
      .toBe('https://portal.carelink.example')
    expect(corsHeadersFor('https://portal.carelink.example.attacker.test', origins)).toBeNull()
    expect(corsHeadersFor('https://evil.example', origins)).toBeNull()
    expect(corsHeadersFor('null', origins)).toBeNull()
  })

  it('responds to allowed POST preflights with only required headers and methods', () => {
    const request = new Request('https://edge.carelink.example/b-external-upload', {
      method: 'OPTIONS',
      headers: {
        Origin: 'http://localhost:5173',
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'authorization, content-type',
      },
    })
    const response = preflightResponse(request, origins)

    expect(response?.status).toBe(204)
    expect(response?.headers.get('access-control-allow-origin')).toBe('http://localhost:5173')
    expect(response?.headers.get('access-control-allow-methods')).toBe('POST, OPTIONS')
    expect(response?.headers.get('access-control-allow-credentials')).toBeNull()
  })

  it('rejects unapproved and malformed preflights', () => {
    const unapproved = new Request('https://edge.carelink.example/b-report-download', {
      method: 'OPTIONS', headers: { Origin: 'https://attacker.test', 'Access-Control-Request-Method': 'POST' },
    })
    const malformed = new Request('https://edge.carelink.example/b-report-download', {
      method: 'OPTIONS', headers: { Origin: 'https://portal.carelink.example' },
    })
    const unsupportedMethod = new Request('https://edge.carelink.example/b-report-download', {
      method: 'OPTIONS', headers: {
        Origin: 'https://portal.carelink.example', 'Access-Control-Request-Method': 'DELETE',
      },
    })
    const unsupportedHeader = new Request('https://edge.carelink.example/b-report-download', {
      method: 'OPTIONS', headers: {
        Origin: 'https://portal.carelink.example', 'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'x-unapproved-header',
      },
    })

    expect(preflightResponse(unapproved, origins)?.status).toBe(403)
    expect(preflightResponse(malformed, origins)?.status).toBe(403)
    expect(preflightResponse(unsupportedMethod, origins)?.status).toBe(403)
    expect(preflightResponse(unsupportedHeader, origins)?.status).toBe(403)
  })
})
