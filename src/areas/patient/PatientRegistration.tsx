import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import type { Contact, PatientRegistration } from '../../contract/types'
import { ApiError } from '../../contract/errors'
import { AdapterPendingError } from '../../data/pending'
import { createControlledPatientEnrollment, type AdultPatientEnrollment, type ControlledPatientEnrollment } from '../../data'
import { hasAuthFragment } from '../../data/controlled-recovery-url'
import { ControlledEnrollmentAccess } from './ControlledEnrollmentAccess'
import { isPatientMockMode, patientService } from './service'
import { localDateInputValue } from './validation'
import { patientConsentDocuments, patientConsentVersions } from './consent-policy'
import { enrollmentRequestIdAfterPayloadChange, GuardianRegistrationUnavailableError, isControlledPatientEnrollmentUser, isMinorOn, patientRegistrationFailureMessage, resetPatientConsentsAfterStalePolicy, validatePatientRegistration, type PatientRegistrationValues } from './registration-validation'
import './patient.css'

const initial: PatientRegistrationValues = {
  fullName:'', dateOfBirth:'', gender:'', identityType:'cnic', identityNumber:'', phone:'', email:'', password:'', address:'',
  emergencyName:'', emergencyRelation:'', emergencyPhone:'', guardianName:'', guardianRelation:'', guardianPhone:'',
  terms:false as unknown as true, privacy:false as unknown as true, emergencyConsent:false as unknown as true,
}

// A blank allowlist keeps hosted registration closed. Even the one allowlisted
// confirmed fictional Auth identity remains subject to A's disabled server gate.
const controlledEnrollmentUserId = import.meta.env.VITE_B_CONTROLLED_PATIENT_ENROLLMENT_USER_ID

const enrollmentMessages = {
  UNAUTHENTICATED: 'Confirm your email before continuing.',
  REGISTRATION_NOT_CONFIRMED: 'Confirm your email before continuing. Phone-based features require a confirmed phone.',
  ADULT_ENROLLMENT_REQUIRED: 'Verified guardian registration is not available yet.',
  CONSENT_POLICY_UNAVAILABLE: 'The current consent documents are unavailable.',
  CONSENT_POLICY_CHANGED: 'The published consent versions changed. Your selections were cleared. Refresh and review the current documents before retrying.',
  VALIDATION_FAILED: 'Check the information you entered and try again.',
  RATE_LIMITED: 'Too many attempts. Try again later.',
  IDEMPOTENCY_CONFLICT: 'This registration request has changed. Recover your account or contact support.',
  REGISTRATION_UNAVAILABLE: 'Registration is unavailable. Try again later.',
} as const

const genderValues: Readonly<Record<string, AdultPatientEnrollment['gender']>> = {
  Female: 'female',
  Male: 'male',
  Other: 'other',
  'Prefer not to say': 'prefer_not_to_say',
}

function ConsentDocuments({ values, onChange }: {
  values: PatientRegistrationValues
  onChange: (field: 'terms' | 'privacy' | 'emergencyConsent', checked: boolean) => void
}) {
  return <fieldset className="space-y-4 border-t border-line pt-4 sm:col-span-2">
    <legend className="mb-2 font-display font-bold text-navy">Consent documents</legend>
    {patientConsentDocuments.map(document => <article className="rounded-control border border-line bg-paper p-4" key={document.type}>
      <h2 className="font-display font-bold text-navy">{document.title} · {document.version}</h2>
      <p className="mt-2 whitespace-pre-wrap text-sm text-ink">{document.text}</p>
      <label className="mt-4 flex items-start gap-3 border-t border-line pt-3 text-sm">
        <input type="checkbox" checked={Boolean(values[document.field])}
          onChange={event => onChange(document.field, event.currentTarget.checked)} />
        <span>I have read and explicitly agree to {document.title} ({document.version}).</span>
      </label>
    </article>)}
  </fieldset>
}

export function PatientRegistration() {
  const mockMode = isPatientMockMode()
  const [enrollment] = useState(() => !mockMode && controlledEnrollmentUserId &&
    isControlledPatientEnrollmentUser(controlledEnrollmentUserId, controlledEnrollmentUserId)
    ? createControlledPatientEnrollment?.(controlledEnrollmentUserId) : undefined)
  useEffect(() => {
    if (!enrollment && hasAuthFragment(window.location.hash)) {
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
    }
  }, [enrollment])
  if (enrollment) return <ControlledEnrollmentAccess enrollment={enrollment}>
    {verified => <PatientRegistrationForm enrollment={verified} />}
  </ControlledEnrollmentAccess>
  return <PatientRegistrationForm />
}

function PatientRegistrationForm({ enrollment }: { enrollment?: ControlledPatientEnrollment }) {
  const requestId = useRef<string | null>(null)
  const [values, setValues] = useState<PatientRegistrationValues>(initial)
  const [errors, setErrors] = useState<string[]>([])
  const [failure, setFailure] = useState('')
  const [carelinkId, setCarelinkId] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const mockMode = isPatientMockMode()
  const [controlledUserAllowed, setControlledUserAllowed] = useState(Boolean(enrollment))
  const liveEnrollmentEnabled = mockMode || controlledUserAllowed
  const minor = isMinorOn(values.dateOfBirth)

  function updateValue<K extends keyof PatientRegistrationValues>(key: K, value: PatientRegistrationValues[K]) {
    const next = { ...values, [key]: value }
    requestId.current = enrollmentRequestIdAfterPayloadChange(requestId.current, values, next)
    setValues(next)
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (submitting || (!mockMode && !liveEnrollmentEnabled)) return
    setFailure('')
    if (minor && !mockMode) {
      setFailure(new GuardianRegistrationUnavailableError().message)
      return
    }
    const result = validatePatientRegistration(values, localDateInputValue(), mockMode)
    if (!result.success) {
      setErrors(result.errors)
      return
    }
    setErrors([])
    const valid = result.data
    const registrationFields = {
      fullName: valid.fullName, dateOfBirth: valid.dateOfBirth, gender: valid.gender,
      identityType: valid.identityType, identityNumber: valid.identityNumber, phone: valid.phone,
      address: valid.address,
      emergencyContact: { name: valid.emergencyName, relation: valid.emergencyRelation, phone: valid.emergencyPhone },
      consents: { terms: true, privacy: true, emergency: true } as const,
    }
    const guardian: Contact | undefined = isMinorOn(valid.dateOfBirth) ? {
      name: valid.guardianName, relation: valid.guardianRelation, phone: valid.guardianPhone,
    } : undefined
    setSubmitting(true)
    try {
      if (!mockMode) {
        const currentUserId = await enrollment?.getIdentity() ?? null
        if (!isControlledPatientEnrollmentUser(controlledEnrollmentUserId, currentUserId)) {
          setControlledUserAllowed(false)
          setFailure(enrollmentMessages.REGISTRATION_UNAVAILABLE)
          return
        }
      }
      if (mockMode) {
        const payload: PatientRegistration = {
          ...registrationFields,
          email: valid.email.trim().toLowerCase(), password: valid.password,
        }
        const created = await patientService.register(payload, guardian)
        setCarelinkId(created.carelinkId)
      } else {
        const gender = genderValues[registrationFields.gender]
        const identityType = registrationFields.identityType
        if (!gender || !enrollment) {
          setFailure(enrollmentMessages.REGISTRATION_UNAVAILABLE)
          return
        }
        if (identityType === 'b_form') {
          setFailure(new GuardianRegistrationUnavailableError().message)
          return
        }
        requestId.current ??= crypto.randomUUID()
        const created = await enrollment.enroll(requestId.current, {
          ...registrationFields, gender, identityType, consentVersions: patientConsentVersions,
        })
        if ('code' in created) {
          if (created.code === 'CONSENT_POLICY_CHANGED') {
            requestId.current = null
            setValues(current => resetPatientConsentsAfterStalePolicy(current))
            setErrors([])
          }
          setFailure(enrollmentMessages[created.code] ?? enrollmentMessages.REGISTRATION_UNAVAILABLE)
          return
        }
        setCarelinkId(created.carelinkId)
      }
    } catch (error) {
      setFailure(error instanceof AdapterPendingError
        ? 'Patient signup is waiting for the approved shared authentication service.'
        : error instanceof GuardianRegistrationUnavailableError || error instanceof ApiError
          ? error.message
          : patientRegistrationFailureMessage(error))
    } finally {
      setSubmitting(false)
    }
  }

  function input<K extends keyof PatientRegistrationValues>(key: K, label: string, type = 'text', required = true) {
    return <label className="b-field"><span>{label}{required ? ' *' : ''}</span><input className="b-input" type={type} max={key === 'dateOfBirth' ? localDateInputValue() : undefined} required={required} value={String(values[key] ?? '')} autoComplete={key === 'password' ? 'new-password' : undefined} onChange={e => {
      const value = e.target.value
      if (key === 'dateOfBirth' && !mockMode && isMinorOn(value)) {
        const next = { ...initial, dateOfBirth: value }
        requestId.current = enrollmentRequestIdAfterPayloadChange(requestId.current, values, next)
        setValues(next)
        setErrors([])
        setFailure('')
      } else {
        updateValue(key, value as PatientRegistrationValues[K])
      }
    }} /></label>
  }

  if (!mockMode && !liveEnrollmentEnabled) return <main className="b-registration"><section className="b-card mx-auto max-w-3xl"><h1 className="font-display text-2xl font-bold text-navy">Patient registration</h1><p className="mt-3 text-sm text-muted" role="status">Controlled fictional enrollment is limited to the approved, confirmed Auth identity. No account or identity information is collected here. Hosted enrollment remains subject to the server-side gate.</p><ConsentDocuments values={values} onChange={(field, checked) => updateValue(field, checked as true)} /><button type="button" disabled className="b-button b-button-primary mt-5 w-full sm:w-auto">Patient enrollment unavailable</button><Link className="b-link ml-4 inline-flex" to="/signin?role=patient">Return to sign in</Link></section></main>

  if (carelinkId) return <main className="b-registration"><section className="b-card mx-auto max-w-xl"><p className="b-demo-tag">{mockMode ? 'Mock mode · fictional data' : 'Patient registration'}</p><h1 className="mt-4 font-display text-2xl font-bold text-navy">Registration complete</h1><p className="mt-3 text-sm text-muted">{mockMode ? 'Your mock patient profile was created for this preview. Use this fictional CareLink ID in the patient and lab demo:' : 'Your patient registration was accepted by the configured registration service. Your CareLink ID is:'}</p><p className="mt-4 rounded-control bg-ice p-4 font-display text-xl font-bold text-navy">{carelinkId}</p><p className="mt-3 text-xs text-muted">{mockMode ? 'No live account was created, and the password or identity number was not saved by this mock. Authentication is not part of this preview.' : 'Your password and identity number are not displayed again by this screen.'}</p><Link className="b-button b-button-primary mt-5 inline-flex" to={mockMode ? '/app/patient' : '/signin?role=patient'}>{mockMode ? 'Return to patient preview' : 'Continue to patient sign in'}</Link></section></main>

  return <main className="b-registration"><section className="b-card mx-auto max-w-3xl"><div className="mb-5"><p className="b-demo-tag">{mockMode ? 'Mock registration · fictional data only' : 'Patient registration'}</p><h1 className="mt-3 font-display text-2xl font-bold text-navy">Create your patient account</h1><p className="mt-1 text-sm text-muted">{mockMode ? 'Your identity number is used only for this local mock and is never stored.' : 'Your information is sent to the configured patient registration service.'}</p></div><form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
    {input('fullName','Full name')}{input('dateOfBirth','Date of birth','date')}
    {minor && !mockMode ? <p role="alert" className="rounded-control border border-line bg-ice p-4 text-sm text-ink sm:col-span-2">Patients under 18 require a B-Form and a verified guardian link. The approved live registration service does not accept guardian details yet, so registration is unavailable and no guardian identity information is requested.</p> : <>
    <label className="b-field"><span>Gender *</span><select className="b-input" required value={values.gender} onChange={e => updateValue('gender',e.target.value)}><option value="">Choose</option><option>Female</option><option>Male</option><option>Other</option><option>Prefer not to say</option></select></label>
    <label className="b-field"><span>Identity type *</span><select className="b-input" required value={values.identityType} onChange={e => updateValue('identityType',e.target.value as PatientRegistrationValues['identityType'])}><option value="cnic">CNIC (adult)</option>{mockMode && <option value="b_form">B-Form (minor)</option>}<option value="passport">Passport (overseas)</option></select></label>
    {input('identityNumber', values.identityType === 'cnic' ? 'CNIC number' : values.identityType === 'b_form' ? 'B-Form number' : 'Passport number')}{input('phone','Phone','tel')}{mockMode && <>{input('email','Email','email')}{input('password','Password (minimum 10 characters)','password')}</>}
    <label className="b-field sm:col-span-2"><span>Address *</span><textarea className="b-input min-h-20" required value={values.address} onChange={e => updateValue('address',e.target.value)}/></label>
    {minor && <fieldset className="grid gap-4 rounded-control border border-line bg-paper p-4 sm:col-span-2 sm:grid-cols-2"><legend className="px-1 font-display font-bold text-navy">Guardian information for this mock registration</legend><p className="text-sm text-muted sm:col-span-2">This preview records guardian contact details only. It does not verify a guardian account or create a live guardian link.</p>{input('guardianName','Guardian full name')}{input('guardianRelation','Relationship to patient')}{input('guardianPhone','Guardian phone','tel')}</fieldset>}
    <h2 className="font-display font-bold text-navy sm:col-span-2">Emergency contact</h2>{input('emergencyName','Contact name')}{input('emergencyRelation','Relationship')}{input('emergencyPhone','Contact phone','tel')}
    <ConsentDocuments values={values} onChange={(field, checked) => updateValue(field, checked as true)} />
    <button className="b-button b-button-primary sm:col-span-2" disabled={submitting}>{submitting ? 'Creating account…' : mockMode ? 'Create mock patient profile' : 'Create patient account'}</button>
    <p className="text-center text-sm text-muted sm:col-span-2">{mockMode ? <>Already registered? <Link className="b-link" to="/app/patient">Open the patient preview</Link></> : <>Already registered? <Link className="b-link" to="/signin?role=patient">Sign in or recover access</Link></>}</p>
    </>}
    {errors.length > 0 && <ul className="list-inside list-disc text-sm text-danger sm:col-span-2" role="alert">{errors.map(e=><li key={e}>{e}</li>)}</ul>}{failure && <p role="alert" className="text-sm text-danger sm:col-span-2">{failure}</p>}
  </form></section></main>
}
