import { useEffect, useRef, useState } from 'react'
import type { UUID } from '../../../contract/types'
import { draftPdfLabRows, emptyPdfLabDraft, maxPdfRows, validPdfLabDrafts, type PdfLabDraft } from './pdf-lab-rows'
import { explainReviewedLabPdf, readAttachedLabPdf } from './reader'

const fields = [['testName', 'Test name'], ['result', 'Result'], ['unit', 'Unit'], ['referenceRange', 'Reference range as printed'], ['abnormalFlag', 'Lab flag (if printed)']] as const

export function PdfLabReview({ recordId, onReviewed }: { recordId: UUID; onReviewed: (insight: Awaited<ReturnType<typeof explainReviewedLabPdf>>) => void }) {
  const [rows, setRows] = useState<PdfLabDraft[] | null>(null)
  const [text, setText] = useState('')
  const [source, setSource] = useState<'attachment' | 'local'>('attachment')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const generation = useRef(0)
  const abort = useRef<AbortController | null>(null)
  useEffect(() => () => { generation.current++; abort.current?.abort() }, [])

  async function read(file?: File) {
    const current = ++generation.current
    abort.current?.abort()
    const controller = new AbortController()
    abort.current = controller
    setBusy(true); setRows(null); setText(''); setError('')
    const timer = setTimeout(() => controller.abort(), 20_000)
    try {
      const content = file ? await (await import('./pdf-lab-text')).readPdfLabText(file, controller.signal) : await readAttachedLabPdf(recordId, controller.signal)
      if (generation.current !== current) return
      setSource(file ? 'local' : 'attachment')
      setText(content)
      const drafts = draftPdfLabRows(content)
      setRows(drafts.length ? drafts : [emptyPdfLabDraft()])
    } catch {
      if (generation.current === current) setError('Could not read this PDF. Open the original report and select its downloaded PDF copy, or check that it is a readable PDF under 10 MB.')
    } finally {
      clearTimeout(timer)
      if (generation.current === current) setBusy(false)
    }
  }

  function edit(index: number, key: keyof PdfLabDraft, value: string) {
    setError('')
    setRows(old => old?.map((row, i) => i === index ? { ...row, [key]: value } : row) ?? null)
  }

  async function explain() {
    if (busy || !rows) return
    if (!validPdfLabDrafts(rows)) {
      const incomplete = rows.flatMap((row, index) => !row.testName.trim() || !row.result.trim() ? [index + 1] : [])
      setError(incomplete.length
        ? `Result ${incomplete.join(', ')} needs a test name and result. Fill in only values printed on the report, or remove the incomplete row.`
        : 'At least one valid test result is required. Keep each field within 250 characters.')
      return
    }
    const current = ++generation.current
    setBusy(true); setError('')
    try {
      const result = await explainReviewedLabPdf(recordId, rows)
      if (generation.current === current) onReviewed(result)
    } catch {
      if (generation.current === current) setError('Could not prepare the explanation. Reopen the authorized record and try again.')
    } finally {
      if (generation.current === current) setBusy(false)
    }
  }

  return <section className="ai-fact-card space-y-3" aria-label="Review PDF test results">
    <h3 className="ai-section-heading">Read your report PDF</h3>
    <p className="text-sm text-muted">This record has no structured test rows. Read its attachment here, or select the original PDF you downloaded. Review the results against the report before continuing. Nothing is saved to the medical record or sent to the AI provider.</p>
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" className="b-button b-button-secondary" disabled={busy} onClick={() => void read()}>Read attached PDF</button>
      <label className="b-field"><span>Choose downloaded PDF</span><input type="file" accept="application/pdf,.pdf" disabled={busy} onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void read(file) }}/></label>
    </div>
    {busy && <p role="status" className="text-sm text-muted">Preparing report…</p>}
    {error && !rows && <p role="alert" className="text-sm text-danger">{error}</p>}
    {rows && <>
      <p className="text-sm font-semibold text-navy">{source === 'attachment' ? 'Draft from the authorized attachment' : 'Draft from your selected local PDF (not independently matched to the attachment)'}</p>
      {text ? <details className="rounded-control border border-line p-3"><summary className="cursor-pointer text-sm font-semibold">View extracted text</summary><pre className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap text-xs">{text}</pre></details> : <p className="text-sm text-muted">No readable text was found. You may transcribe exact results while viewing the original report. Do not guess missing values.</p>}
      <p className="text-sm text-muted">Correct any extraction errors, remove unrelated rows, or add results copied from the PDF. A written reference interval is preserved, not interpreted as confirmed numeric bounds.</p>
      {rows.map((row, index) => <fieldset className="rounded-control border border-line p-3" disabled={busy} key={index}>
        <legend className="text-sm font-semibold text-navy">Result {index + 1}</legend>
        <div className="grid gap-3 sm:grid-cols-2">{fields.map(([key, label]) => <label className="b-field" key={key}><span>{label}</span><input className="b-input" value={row[key]} maxLength={250} onChange={event => edit(index, key, event.target.value)}/></label>)}</div>
        <button type="button" className="b-link mt-2" onClick={() => { setError(''); setRows(old => old!.filter((_, i) => i !== index)) }}>Remove result</button>
      </fieldset>)}
      <button type="button" className="b-button b-button-secondary" disabled={busy || rows.length >= maxPdfRows} onClick={() => { setError(''); setRows(old => [...old!, emptyPdfLabDraft()]) }}>Add test result</button>
      <p className="rounded-control border border-line p-3 text-sm">By choosing <strong>Confirm and explain results</strong>, I confirm I checked these results against this record’s original report. They match what is printed, and missing details have been left blank.</p>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <button type="button" className="b-button b-button-primary" disabled={busy} onClick={() => void explain()}>{busy ? 'Preparing explanation…' : 'Confirm and explain results'}</button>
    </>}
  </section>
}
