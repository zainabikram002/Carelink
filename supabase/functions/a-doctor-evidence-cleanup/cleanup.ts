import { removeObjects } from '../a-doctor-enrollment/stage.ts'

const path = /^[0-9a-f-]{36}\/[0-9a-f-]{36}[.](pdf|jpg|png)$/
type Config = { url: string; serviceKey: string; enabled: boolean }

export function cleanupEvidence(config: Config, send: typeof fetch = fetch) {
  const { url, serviceKey, enabled } = config
  async function expired(p_deleted: string | null) {
    const response = await send(url + '/rest/v1/rpc/a_expired_doctor_evidence', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
      headers: { apikey:serviceKey, Authorization:'Bearer ' + serviceKey, 'Content-Type':'application/json' },
      body: JSON.stringify({p_deleted}),
    })
    if (!response.ok) throw Error('Cleanup unavailable')
    const rows = await response.json()
    if (!Array.isArray(rows)) throw Error('Invalid batch')
    return rows
  }
  return async (request: Request) => {
    if (!enabled || !serviceKey || !url.startsWith('https://') || request.method !== 'POST' ||
        request.headers.get('authorization') !== 'Bearer ' + serviceKey) return new Response(null,{status:403})
    try {
      const batch = await expired(null)
      for (const row of batch) {
        if (typeof row?.id !== 'string' || !Array.isArray(row.paths) || row.paths.length !== 3 ||
            !row.paths.every((p: unknown) => typeof p === 'string' && path.test(p)) ||
            !await removeObjects(config,row.paths,send)) return new Response(null,{status:503})
        await expired(row.id)
      }
      return Response.json({ cleaned:batch.length })
    } catch { return new Response(null,{status:503}) }
  }
}
