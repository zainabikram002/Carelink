// Edge request boundary. Count actual streamed bytes, not just Content-Length.
type JsonResult = { ok: true; value: unknown } | { ok: false; status: 400 | 413 | 415 }

export async function readBoundedJson(request: Request, maxBytes: number): Promise<JsonResult> {
  const mediaType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
  if (mediaType !== 'application/json') return { ok: false, status: 415 }
  const declared = request.headers.get('content-length')
  if (declared !== null) {
    if (!/^\d+$/.test(declared) || !Number.isSafeInteger(Number(declared))) return { ok: false, status: 400 }
    if (Number(declared) > maxBytes) return { ok: false, status: 413 }
  }
  const reader = request.body?.getReader()
  if (!reader) return { ok: false, status: 400 }
  const bytes = new Uint8Array(maxBytes)
  let size = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (value.byteLength > maxBytes - size) return { ok: false, status: 413 }
      bytes.set(value, size)
      size += value.byteLength
    }
    const value: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, size)))
    return { ok: true, value }
  } catch {
    return { ok: false, status: 400 }
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}
