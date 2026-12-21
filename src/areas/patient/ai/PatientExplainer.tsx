import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, ArrowUpRight, BookOpen, Check, ChevronDown, ChevronUp, ClipboardList, Clock3, FileText, FlaskConical, Info, MessageSquareText, Pill, Sparkles, X, type LucideIcon } from 'lucide-react'
import type { MedicalRecord } from '../../../contract/types'
import { AccessibleActionDialog } from '../AccessibleActionDialog'
import { limitation, taskForRecord, type PatientInsight, type PatientTask, type SourceField } from './insights'
import type { LaboratoryExplanationRow } from './lab'
import { friendlyComparison, type ResultTone } from './presentation'
import { explainSelectedRecord } from './reader'
import './insights.css'

const actions: Record<PatientTask, { title: string; description: string; icon: LucideIcon }> = {
  patient_lab_explanation: { title: 'Understand this report', description: 'Understand what each test measures and what your results say, in simple words.', icon: FlaskConical },
  patient_consultation_explanation: { title: 'Understand my consultation', description: 'See what your doctor recorded, organized into easy-to-read sections.', icon: ClipboardList },
  patient_medication_instructions: { title: 'My medicine instructions', description: 'Find the medicine instructions recorded by your doctor.', icon: Pill },
}
const sourceNames = { hospital_verified: 'Hospital verified', clinic_verified: 'Clinic verified', lab_submitted: 'Laboratory submitted', patient_uploaded: 'Patient uploaded' }
const resultIcons: Record<ResultTone, LucideIcon> = { lower: ArrowDown, within: Check, higher: ArrowUp, unknown: Info, written: MessageSquareText, confirm: Info }

function FieldList({ fields }: { fields: SourceField[] }) {
  return <dl className="ai-fields">{fields.map(field => <div key={field.label} className="ai-field">
    <dt>{field.label}</dt><dd>{field.value ?? <span className="ai-missing">Not recorded</span>}</dd>
  </div>)}</dl>
}

function Disclosure({ title, description, icon: Icon = FileText, children }: { title: string; description: string; icon?: LucideIcon; children: ReactNode }) {
  const [expanded, setExpanded] = useState(false)
  const id = useId()
  return <section className="ai-disclosure">
    <button type="button" className="ai-disclosure-trigger" aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded(value => !value)}>
      <span className="ai-disclosure-icon"><Icon size={20} aria-hidden="true"/></span>
      <span className="ai-disclosure-text"><span className="ai-disclosure-title">{expanded ? title.replace(/^View /, 'Hide ') : title}</span><span>{description}</span></span>
      {expanded ? <ChevronUp size={20} aria-hidden="true"/> : <ChevronDown size={20} aria-hidden="true"/>}
    </button>
    <div id={id} hidden={!expanded}>{expanded && <div className="ai-disclosure-content">{children}</div>}</div>
  </section>
}

function OriginalLabValues({ rows }: { rows: LaboratoryExplanationRow[] }) {
  return <div className="ai-original-grid">{rows.map((row,index) => <article className="ai-original-card" key={`${row.test}-${index}`}>
    <h4>{row.test}</h4>
    <dl className="ai-original-fields">
      <div><dt>Recorded result</dt><dd>{row.value}</dd></div>
      <div><dt>Unit</dt><dd>{row.unit}</dd></div>
      <div><dt>Lab’s reference range</dt><dd>{row.reference}</dd></div>
      <div><dt>Lab’s original flag</dt><dd>{row.originalFlag}</dd></div>
    </dl>
    {row.needsConfirmation && <p className="ai-original-note">The original flag and calculated comparison disagree.</p>}
  </article>)}</div>
}

function LabResultCard({ row }: { row: LaboratoryExplanationRow }) {
  const comparison = friendlyComparison(row)
  const StatusIcon = resultIcons[comparison.tone]
  return <article className={`ai-result-card ai-result-${comparison.tone}`}>
    <div className="ai-result-top">
      <span className="ai-status-icon"><StatusIcon size={19} aria-hidden="true"/></span>
      <span className="ai-status">{comparison.label}</span>
    </div>
    <h4>{row.test}</h4>
    <div className="ai-result-description">
      {row.educational ? <><p>{row.educational.text}</p><a className="ai-learn-link" href={row.educational.url} target="_blank" rel="noreferrer" aria-label={`About ${row.test}`}>About this test <ArrowUpRight size={13} aria-hidden="true"/></a></> : <p>See your original laboratory report for more information about this test.</p>}
    </div>
    <div className="ai-result-meaning"><h5>What your result says</h5><p>{comparison.message}</p></div>
  </article>
}

function LabExplanation({ result }: { result: Extract<PatientInsight, { task: 'patient_lab_explanation' }> }) {
  return <>
    {result.incomplete && <div className="ai-notice" role="status"><Info size={20} aria-hidden="true"/><div><strong>{result.rows.length ? 'Some results could not be explained' : 'Not enough information to explain this report'}</strong><p>{result.rows.length ? 'Some entries do not have clear recorded details.' : 'We do not have enough recorded test details to compare your results.'} View the original report and ask your laboratory if you need help. We will not guess results from an attachment.</p></div></div>}
    {result.rows.length > 0 && <section className="ai-results">
      <h3 className="ai-section-heading">Your report, in simple words</h3>
      <p className="ai-section-intro">See what each test checks and how your result compares with the range provided by your own laboratory.</p>
      <div className="ai-result-grid">{result.rows.map((row,index) => <LabResultCard key={`${row.test}-${index}`} row={row}/>)}</div>
      <div className="ai-interpretation-note"><Info size={18} aria-hidden="true"/><p>A result outside the lab’s range does not, by itself, tell you whether you have a health condition. Your clinician can interpret your report with the rest of your medical history.</p></div>
      <Disclosure title="View original report values" description="Recorded results, units, reference ranges and laboratory flags.">
        <OriginalLabValues rows={result.rows}/>
      </Disclosure>
    </section>}
    {result.source.reviewStatus === 'reviewed_by_doctor' && <p className="ai-notice">This report has been marked doctor reviewed. The doctor’s interpretation is not included here; check the original clinical record.</p>}
  </>
}

const consultationTitles: Record<string, string> = {
  'Reason for the consultation': 'Why you visited',
  'What the doctor documented': 'What your doctor noted',
  'Clinician-recorded assessment': 'Your doctor’s recorded assessment',
  'Instructions given by the doctor': 'Your doctor’s plan',
  'Prescribed medications': 'Medicine instructions',
  'Recommended tests': 'Tests your doctor recommended',
  'Follow-up instructions': 'Follow-up instructions',
}
function ConsultationExplanation({ result }: { result: Extract<PatientInsight, { task: 'patient_consultation_explanation' }> }) {
  const available = result.sections.filter(section => section.fields.some(field => field.value !== null))
  const missing = result.sections.flatMap(section => section.fields.filter(field => field.value === null).map(field => section.fields.length === 1 ? consultationTitles[section.title] ?? section.title : field.label))
  return <section className="ai-results">
    <h3 className="ai-section-heading">Your visit, at a glance</h3>
    <p className="ai-section-intro">The details below come from your doctor’s notes. The original wording is preserved.</p>
    {available.length > 0 ? <div className="ai-section-list">{available.map(section => <article key={section.title} className="ai-fact-card">
      <h4>{consultationTitles[section.title] ?? section.title}</h4>
      <FieldList fields={section.fields.filter(field => field.value !== null)}/>
    </article>)}</div> : <div className="ai-notice"><Info size={20} aria-hidden="true"/><p>No detailed consultation notes are available in this record. Open your original record or contact your clinician for clarification.</p></div>}
    {missing.length > 0 && <Disclosure title="View details not recorded" description="Some information was not included in the doctor’s notes." icon={Info}>
      <p className="ai-source-text">Not specified in the consultation:</p><ul className="ai-missing-list">{missing.map(label => <li key={label}>{label}</li>)}</ul>
    </Disclosure>}
  </section>
}

const importantMedicineFields = [
  { key: 'Prescribed dose', title: 'How much', icon: Pill },
  { key: 'Frequency', title: 'How often', icon: ClipboardList },
  { key: 'Timing', title: 'When to take it', icon: Clock3 },
] as const

function MedicationExplanation({ result }: { result: Extract<PatientInsight, { task: 'patient_medication_instructions' }> }) {
  const core = new Set<string>(importantMedicineFields.map(field => field.key))
  const fields = result.instructions.filter(field => !core.has(field.label))
  const available = fields.filter(field => field.value !== null)
  const missing = fields.filter(field => field.value === null)
  return <section className="ai-results">
    <h3 className="ai-section-heading">Your medicine instructions</h3>
    <p className="ai-section-intro">These details are copied from this prescription record, not generated. If instructions have changed, check with your prescribing clinician.</p>
    <div className="ai-medication-grid">{importantMedicineFields.map(({ key, title, icon: Icon }) => {
      const value = result.instructions.find(field => field.label === key)?.value
      return <div className="ai-medicine-tile" key={key}><span className="ai-medicine-icon"><Icon size={21} aria-hidden="true"/></span><h4>{title}</h4><p className={value ? 'ai-medicine-value' : 'ai-medicine-missing'}>{value ?? 'Not recorded'}</p></div>
    })}</div>
    {result.needsClarification && <div className="ai-notice ai-medicine-notice"><Info size={20} aria-hidden="true"/><div><strong>Check unclear instructions with your doctor</strong><p>Some instructions may be missing or unclear. Confirm the exact dose, frequency or timing with the prescribing clinician. No times or doses have been inferred.</p></div></div>}
    {available.length > 0 && <article className="ai-fact-card ai-medication-card"><h4>Other recorded prescription details</h4><FieldList fields={available}/></article>}
    {missing.length > 0 && <Disclosure title="View details not recorded" description="Other prescription fields that were not supplied." icon={Info}>
      <p className="ai-source-text">Not specified in the prescription:</p><ul className="ai-missing-list">{missing.map(field => <li key={field.label}>{field.label}</li>)}</ul>
    </Disclosure>}
  </section>
}

function ExplanationBody({ result }: { result: PatientInsight }) {
  if (result.task === 'patient_lab_explanation') return <LabExplanation result={result}/>
  if (result.task === 'patient_consultation_explanation') return <ConsultationExplanation result={result}/>
  return <MedicationExplanation result={result}/>
}

function SourceCard({ source }: { source: PatientInsight['source'] }) {
  return <div className="ai-source-card">
    <span className="ai-source-icon"><FileText size={20} aria-hidden="true"/></span>
    <div className="ai-source-info"><p className="ai-source-label">From your medical record</p><h3>{source.title}</h3><p>{source.provider} · {new Intl.DateTimeFormat('en-PK', { dateStyle: 'medium', timeZone: 'Asia/Karachi' }).format(new Date(source.date))}</p></div>
    <div className="ai-source-badges"><span className="b-badge b-badge-blue">{sourceNames[source.recordSource]}</span>{source.reviewStatus && <span className="b-badge b-badge-gray">{source.reviewStatus === 'reviewed_by_doctor' ? 'Doctor reviewed' : 'Unreviewed'}</span>}</div>
  </div>
}

/** Mounted only on a selected owned record in development mock mode. No provider call. */
export function PatientExplainer({ record }: { record: MedicalRecord }) {
  const task = taskForRecord(record)
  const [state, setState] = useState<{ status: 'closed' | 'loading' | 'error' } | { status: 'ready'; insight: PatientInsight }>({ status: 'closed' })
  const generation = useRef(0)
  const panelId = useId()
  const titleId = useId()
  const descriptionId = useId()
  useEffect(() => () => { generation.current += 1 }, [])
  if (!task) return null
  const action = actions[task], Icon = action.icon
  const close = () => { generation.current += 1; setState({ status: 'closed' }) }
  async function open() {
    if (!task) return
    const request = ++generation.current
    setState({ status: 'loading' })
    try {
      const insight = await explainSelectedRecord(record.id, task)
      if (generation.current === request) setState({ status: 'ready', insight })
    } catch {
      if (generation.current === request) setState({ status: 'error' })
    }
  }
  return <section className="ai-insight-card" aria-label={action.title}>
    <div className="ai-card-header"><span className="ai-icon"><Icon size={22} aria-hidden="true"/></span><div className="min-w-0"><p className="ai-kicker"><Sparkles size={12} aria-hidden="true"/> CareLink Insights · demo</p><h3>{action.title}</h3><p>{action.description}</p></div></div>
    <button className="b-button b-button-primary mt-4 w-full gap-2" type="button" aria-haspopup="dialog" aria-expanded={state.status !== 'closed'} aria-controls={state.status !== 'closed' ? panelId : undefined} onClick={() => void open()}><BookOpen size={16} aria-hidden="true"/> {action.title}</button>
    {state.status !== 'closed' && <AccessibleActionDialog id={panelId} labelledBy={titleId} describedBy={descriptionId} onClose={close} panelClassName="ai-dialog" lockBackgroundScroll>
      <div className="ai-dialog-header">
        <span className="ai-dialog-icon"><Icon size={28} aria-hidden="true"/></span>
        <div className="ai-dialog-title"><p className="ai-kicker"><Sparkles size={14} aria-hidden="true"/> CareLink Insights · demo</p><h2 id={titleId}>{action.title}</h2><p id={descriptionId}>{action.description}</p></div>
        <button type="button" className="b-icon-button ai-dialog-close" aria-label="Close explanation" data-dialog-initial-focus onClick={close}><X size={21} aria-hidden="true"/></button>
      </div>
      <div className="ai-dialog-body" tabIndex={0} role="region" aria-label="Explanation content">
        {state.status === 'loading' && <div className="ai-loading" role="status"><span className="ai-spinner" aria-hidden="true"/><p>Checking your record and preparing the explanation…</p></div>}
        {state.status === 'error' && <div role="alert" className="ai-notice"><Info size={19} aria-hidden="true"/><div><p>This explanation is unavailable. Your original medical record is unchanged.</p><button type="button" className="b-button b-button-secondary mt-3" onClick={() => void open()}>Try again</button></div></div>}
        {state.status === 'ready' && <><SourceCard source={state.insight.source}/><ExplanationBody result={state.insight}/></>}
        <p className="ai-limitation"><Info size={19} aria-hidden="true"/>{limitation}</p>
      </div>
      <div className="ai-dialog-footer">
        <p>Fictional demo · No records sent to AI.</p>
        <button type="button" className="b-button b-button-secondary" onClick={close}>Return to original record &amp; attachments</button>
      </div>
    </AccessibleActionDialog>}
  </section>
}
