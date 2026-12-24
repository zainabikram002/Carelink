/** A draft transcribed from a selected PDF. It is never saved as a medical record. */
export interface PdfLabDraft {
  testName: string
  result: string
  unit: string
  referenceRange: string
  abnormalFlag: string
}

export const emptyPdfLabDraft = (): PdfLabDraft => ({ testName: '', result: '', unit: '', referenceRange: '', abnormalFlag: '' })
export const maxPdfRows = 100
export const maxPdfBytes = 10 * 1024 * 1024
export const maxPdfText = 60_000

// Recognize ordinary single-line numeric lab tables only. Every candidate is
// editable and must be confirmed against the PDF. Do not infer reference bounds.
const number = '[+-]?\\d+(?:\\.\\d+)?'
const value = `[<>≤≥]?${number}`
const interval = `(?:[\\[(]\\s*${number}\\s*,\\s*${number}\\s*[\\])]|${number}\\s*[-–—]\\s*${number}|[<>≤≥]\\s*${number})`
const flag = '(?:normal|high|low|abnormal|within range|H|L|N|HH|LL)'
const unit = '(?:%|[A-Za-zµμ][A-Za-z0-9µμ%/*^ .-]{0,28}?)'
const rowPattern = new RegExp(`^([A-Za-z][A-Za-z0-9 ()/.,+_-]{0,79}?)\\s+(${value})\\s+(${unit})\\s+(${interval})(?:\\s+(${flag}))?$`, 'i')
const reversePattern = new RegExp(`^([A-Za-z][A-Za-z0-9 ()/.,+_-]{0,79}?)\\s+(${value})\\s+(${interval})\\s+(${unit})(?:\\s+(${flag}))?$`, 'i')

export function draftPdfLabRows(text: string): PdfLabDraft[] {
  if (text.length > maxPdfText) return []
  const rows: PdfLabDraft[] = []
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\|/g, ' ').replace(/\s+/g, ' ').trim()
    if (!line || line.length > 250 || /^(?:patient|carelink|report|date|age|sex|gender|sample|reference|test name|test result|specimen|accession)\b/i.test(line)) continue
    const match = rowPattern.exec(line), reversed = match ? null : reversePattern.exec(line)
    if (!match && !reversed) continue
    const m = (match ?? reversed)!
    rows.push({ testName: m[1]!, result: m[2]!, unit: (match ? m[3] : m[4])!, referenceRange: (match ? m[4] : m[3])!, abnormalFlag: m[5] ?? '' })
    if (rows.length >= maxPdfRows) break
  }
  return rows
}

export function validPdfLabDrafts(rows: readonly PdfLabDraft[]): boolean {
  return rows.length > 0 && rows.length <= maxPdfRows && rows.every(row => row.testName.trim().length > 0 && row.result.trim().length > 0 && Object.values(row).every(value => typeof value === 'string' && value.length <= 250))
}

/** Group text-layer items by baseline and horizontal position. PDF reading order
 * is not trusted; the resulting draft must always be reviewed by the patient. */
export function pdfTextLines(items: readonly unknown[]): string[] {
  if (items.length > 8000) throw new Error('PDF_TEXT_LIMIT')
  const lines: { y: number; parts: { x: number; text: string }[] }[] = []
  let length = 0
  for (const raw of items) {
    if (!raw || typeof raw !== 'object' || !('str' in raw) || typeof raw.str !== 'string' || !raw.str.trim() || !('transform' in raw) || !Array.isArray(raw.transform)) continue
    length += raw.str.length + 1
    if (length > maxPdfText) throw new Error('PDF_TEXT_LIMIT')
    const x = raw.transform[4], y = raw.transform[5]
    if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) continue
    const line = lines.find(row => Math.abs(row.y - y) <= 2)
    if (line) line.parts.push({ x, text: raw.str })
    else lines.push({ y, parts: [{ x, text: raw.str }] })
  }
  return lines.sort((a, b) => b.y - a.y).map(row => row.parts.sort((a, b) => a.x - b.x).map(part => part.text.trim()).join(' '))
}
