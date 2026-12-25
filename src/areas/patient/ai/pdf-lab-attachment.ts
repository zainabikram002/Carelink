import { maxPdfBytes } from './pdf-lab-rows'

/** Only the existing server-authorized Storage signed URL is allowed. No
 * Authorization header or cookies are attached to the file download. */
export function authorizedPdfUrl(raw: string, supabaseOrigin: string): URL {
  const url = new URL(raw), origin = new URL(supabaseOrigin)
  if (url.origin !== origin.origin || url.username || url.password || url.hash || !url.pathname.startsWith('/storage/v1/object/sign/') || !url.searchParams.get('token')) throw new Error('PDF_URL')
  return url
}

export async function downloadAuthorizedPdf(raw: string, expectedBytes: number, origin: string, request: typeof fetch = fetch, signal?: AbortSignal): Promise<Blob> {
  if (!Number.isSafeInteger(expectedBytes) || expectedBytes < 5 || expectedBytes > maxPdfBytes) throw new Error('PDF_SIZE')
  const url = authorizedPdfUrl(raw, origin)
  const response = await request(url.href, { credentials: 'omit', redirect: 'error', cache: 'no-store', referrerPolicy: 'no-referrer', signal })
  if (!response.ok || !response.body) throw new Error('PDF_DOWNLOAD')
  const reader = response.body.getReader()
  const bytes = new Uint8Array(expectedBytes)
  let offset = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (offset + value.length > expectedBytes) throw new Error('PDF_SIZE')
      bytes.set(value, offset)
      offset += value.length
    }
  } finally {
    await reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
  if (offset !== expectedBytes || new TextDecoder().decode(bytes.subarray(0, 5)) !== '%PDF-') throw new Error('PDF_FORMAT')
  return new Blob([bytes], { type: 'application/pdf' })
}
