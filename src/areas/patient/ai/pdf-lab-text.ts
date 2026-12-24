import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { maxPdfBytes, maxPdfText, pdfTextLines } from './pdf-lab-rows'

GlobalWorkerOptions.workerSrc = workerUrl

/** Read text only, in a same-origin worker. Never render embedded PDF content,
 * execute links, send text to a provider, or retain the PDF on the server. */
export async function readPdfLabText(file: Blob, signal?: AbortSignal): Promise<string> {
  if (file.size < 5 || file.size > maxPdfBytes) throw new Error('PDF_SIZE')
  if (new TextDecoder().decode(await file.slice(0, 5).arrayBuffer()) !== '%PDF-') throw new Error('PDF_FORMAT')
  const data = await file.arrayBuffer()
  signal?.throwIfAborted()
  const task = getDocument({ data, maxImageSize: 16000000, useWasm: false, disableFontFace: true })
  const cancel = () => { void task.destroy().catch(() => undefined) }
  signal?.addEventListener('abort', cancel, { once: true })
  try {
    const doc = await task.promise
    if (doc.numPages > 20) throw new Error('PDF_PAGES')
    const output: string[] = []
    let length = 0
    for (let pageIndex = 1; pageIndex <= doc.numPages; pageIndex++) {
      const page = await doc.getPage(pageIndex)
      const content = await page.getTextContent()
      const lines = pdfTextLines(content.items)
      length += lines.reduce((sum, line) => sum + line.length + 1, 0)
      if (length > maxPdfText) throw new Error('PDF_TEXT_LIMIT')
      output.push(...lines)
      page.cleanup()
    }
    return output.join('\n')
  } finally {
    signal?.removeEventListener('abort', cancel)
    await task.destroy()
  }
}
