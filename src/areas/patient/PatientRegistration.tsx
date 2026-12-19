import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { z } from 'zod'
import type { Contact, PatientRegistration } from '../../contract/types'
import { ApiError } from '../../contract/errors'
import { patientService } from './service'
import { localDateInputValue, validateDateOfBirth } from './validation'
import './patient.css'

const formSchema = z.object({
  fullName: z.string().trim().min(2, 'Enter your full name.'), dateOfBirth: z.iso.date('Enter a valid date of birth.').refine(date => !validateDateOfBirth(date), 'Date of birth cannot be in the future.'), gender: z.string().min(1, 'Choose a gender option.'),
  identityType: z.enum(['cnic','b_form','passport']), identityNumber: z.string().trim().min(4, 'Enter your identity number (at least 4 characters).'),
  phone: z.string().trim().min(7, 'Enter a valid phone number.'), email: z.email('Enter a valid email address.'), password: z.string().min(10, 'Password must contain at least 10 characters.'), address: z.string().trim().min(4, 'Enter your address.'),
  emergencyName: z.string().trim().min(2, 'Enter an emergency contact name.'), emergencyRelation: z.string().trim().min(2, 'Enter the relationship.'), emergencyPhone: z.string().trim().min(7, 'Enter a valid emergency contact phone number.'),
  guardianName: z.string().trim(), guardianRelation: z.string().trim(), guardianPhone: z.string().trim(), guardianIdentityNumber: z.string().trim(),
  terms: z.literal(true), privacy: z.literal(true), emergencyConsent: z.literal(true),
})

type Values = z.infer<typeof formSchema>
const initial: Values = {
  fullName:'', dateOfBirth:'', gender:'', identityType:'cnic', identityNumber:'', phone:'', email:'', password:'', address:'',
  emergencyName:'', emergencyRelation:'', emergencyPhone:'', guardianName:'', guardianRelation:'', guardianPhone:'', guardianIdentityNumber:'',
  terms:false as unknown as true, privacy:false as unknown as true, emergencyConsent:false as unknown as true,
}

function isMinor(date: string) {
  if (!date) return false
  const dob = new Date(`${date}T00:00:00`)
  const today = new Date()
  let age = today.getFullYear() - dob.getFullYear()
  const beforeBirthday = today.getMonth() < dob.getMonth() || (today.getMonth() === dob.getMonth() && today.getDate() < dob.getDate())
  if (beforeBirthday) age--
  return age < 18
}

export function PatientRegistration() {
  const [values, setValues] = useState<Values>(initial)
  const [errors, setErrors] = useState<string[]>([])
  const [failure, setFailure] = useState('')
  const [carelinkId, setCarelinkId] = useState('')
  const minor = isMinor(values.dateOfBirth)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setFailure('')
    const result = formSchema.safeParse(values)
    if (!result.success) {
      setErrors(result.error.issues.map(issue => issue.message))
      return
    }
    if (minor && (!values.guardianName.trim() || !values.guardianRelation.trim() || !values.guardianPhone.trim() || values.identityType !== 'b_form' || !values.guardianIdentityNumber.trim())) {
      setErrors(['A minor needs a B-Form and a guardian name, relationship, phone and identity number.'])
      return
    }
    if (!minor && values.identityType === 'b_form') {
      setErrors(['B-Form registration is only for a minor.'])
      return
    }
    setErrors([])
    const payload: PatientRegistration = {
      fullName: values.fullName.trim(), dateOfBirth: values.dateOfBirth, gender: values.gender,
      identityType: values.identityType, identityNumber: values.identityNumber.trim(), phone: values.phone.trim(),
      email: values.email.trim().toLowerCase(), password: values.password, address: values.address.trim(),
      emergencyContact: { name: values.emergencyName.trim(), relation: values.emergencyRelation.trim(), phone: values.emergencyPhone.trim() },
      consents: { terms: true, privacy: true, emergency: true },
    }
    const guardian: (Contact & { identityNumber: string }) | undefined = minor ? {
      name: values.guardianName.trim(), relation: values.guardianRelation.trim(), phone: values.guardianPhone.trim(),
      identityNumber: values.guardianIdentityNumber.trim(),
    } : undefined
    try {
      const created = await patientService.register(payload, guardian)
      setCarelinkId(created.carelinkId)
    } catch (error) {
      setFailure(error instanceof ApiError ? error.message : 'We could not complete registration. Try again.')
    }
  }

  function input<K extends keyof Values>(key: K, label: string, type = 'text', required = true) {
    return <label className="b-field"><span>{label}{required ? ' *' : ''}</span><input className="b-input" type={type} max={key === 'dateOfBirth' ? localDateInputValue() : undefined} required={required} value={String(values[key] ?? '')} autoComplete={key === 'password' ? 'new-password' : undefined} onChange={e => setValues(v => ({ ...v, [key]: e.target.value }))} /></label>
  }

  if (carelinkId) return <main className="b-registration"><section className="b-card mx-auto max-w-xl"><p className="b-demo-tag">Mock mode · fictional data</p><h1 className="mt-4 font-display text-2xl font-bold text-navy">Registration complete</h1><p className="mt-3 text-sm text-muted">Your mock patient profile was created for this preview. Use this fictional CareLink ID in the patient and lab demo:</p><p className="mt-4 rounded-control bg-ice p-4 font-display text-xl font-bold text-navy">{carelinkId}</p><p className="mt-3 text-xs text-muted">No live account was created, and the password or identity number was not saved by this mock. Authentication is not part of this preview.</p><Link className="b-button b-button-primary mt-5 inline-flex" to="/app/patient">Return to patient preview</Link></section></main>

  return <main className="b-registration"><section className="b-card mx-auto max-w-3xl"><div className="mb-5"><p className="b-demo-tag">Mock registration · fictional data only</p><h1 className="mt-3 font-display text-2xl font-bold text-navy">Create your patient account</h1><p className="mt-1 text-sm text-muted">Your identity number is used only for this local mock and is never stored.</p></div><form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
    {input('fullName','Full name')}{input('dateOfBirth','Date of birth','date')}
    <label className="b-field"><span>Gender *</span><select className="b-input" required value={values.gender} onChange={e => setValues(v => ({...v,gender:e.target.value}))}><option value="">Choose</option><option>Female</option><option>Male</option><option>Other</option><option>Prefer not to say</option></select></label>
    <label className="b-field"><span>Identity type *</span><select className="b-input" required value={values.identityType} onChange={e => setValues(v => ({...v,identityType:e.target.value as Values['identityType']}))}><option value="cnic">CNIC (adult)</option><option value="b_form">B-Form (minor)</option><option value="passport">Passport (overseas)</option></select></label>
    {input('identityNumber', values.identityType === 'cnic' ? 'CNIC number' : values.identityType === 'b_form' ? 'B-Form number' : 'Passport number')}{input('phone','Phone','tel')}{input('email','Email','email')}{input('password','Password (minimum 10 characters)','password')}
    <label className="b-field sm:col-span-2"><span>Address *</span><textarea className="b-input min-h-20" required value={values.address} onChange={e => setValues(v => ({...v,address:e.target.value}))}/></label>
    {minor && <fieldset className="grid gap-4 rounded-control border border-line bg-paper p-4 sm:col-span-2 sm:grid-cols-2"><legend className="px-1 font-display font-bold text-navy">Guardian information for a minor</legend>{input('guardianName','Guardian full name')}{input('guardianRelation','Relationship to patient')}{input('guardianPhone','Guardian phone','tel')}{input('guardianIdentityNumber','Guardian CNIC')}</fieldset>}
    <h2 className="font-display font-bold text-navy sm:col-span-2">Emergency contact</h2>{input('emergencyName','Contact name')}{input('emergencyRelation','Relationship')}{input('emergencyPhone','Contact phone','tel')}
    <fieldset className="space-y-3 border-t border-line pt-4 sm:col-span-2"><legend className="mb-2 font-display font-bold text-navy">Consents</legend>{([['terms','I agree to the demo terms.'],['privacy','I have read the privacy notice.'],['emergencyConsent','I understand emergency disclosures are logged.']] as const).map(([key,label])=><label className="flex items-start gap-3 text-sm" key={key}><input type="checkbox" checked={values[key]} onChange={e => setValues(v => ({...v,[key]:e.target.checked as true}))}/><span>{label}</span></label>)}</fieldset>
    {errors.length > 0 && <ul className="list-inside list-disc text-sm text-danger sm:col-span-2" role="alert">{errors.map(e=><li key={e}>{e}</li>)}</ul>}{failure && <p role="alert" className="text-sm text-danger sm:col-span-2">{failure}</p>}
    <button className="b-button b-button-primary sm:col-span-2">Create mock patient profile</button>
    <p className="text-center text-sm text-muted sm:col-span-2">Already registered? <Link className="b-link" to="/app/patient">Open the patient preview</Link></p>
  </form></section></main>
}
