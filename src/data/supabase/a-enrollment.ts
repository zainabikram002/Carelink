import { ApiError, errorMessages, type ErrorCode } from '../../contract/errors'
import type { Site } from '../../contract/enums'
import type { GetClient } from './client'

export type DoctorEvidenceInput = {
  registrationNumber: string; fullName: string; qualification: string; specialty: string
  yearsExperience: number | string; workplace: 'independent' | 'hospital'; hospitalId?: string; department?: string
  verificationConsent: true; documents: { photo: File; licence: File; degree: File }
}

export type DoctorEnrollmentCompleteInput = {
  enrollmentId: string; qualification: string; specialty: string; yearsExperience: number
  verificationConsent: true; workplace: 'independent' | 'hospital'; hospitalId?: string; department?: string
}
export type DoctorEnrollmentContext = {
  identity: { userId: string; loginId: string; email: string; phone: null; phoneVerified: false }
  hospitals: Array<{ id: string; name: string }>
  consentVersion: string
  emailOnlyEnabled: true
}

function failure(message?: unknown): ApiError {
  return new ApiError(typeof message === 'string' && Object.hasOwn(errorMessages, message)
    ? message as ErrorCode : 'FORBIDDEN')
}

const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

function doctorSignupSessionFromFragment(fragment: string) {
  const params = new URLSearchParams(fragment.replace(/^#/, ''))
  const access_token = params.get('access_token')
  const refresh_token = params.get('refresh_token')
  return params.get('type') === 'signup' && access_token && refresh_token
    ? { access_token, refresh_token }
    : null
}

export function supabaseDoctorEnrollment(client: GetClient, site: Site) {
  // Kept in this Portal adapter only. No CareLink role or login is minted.
  let confirmed: DoctorEnrollmentContext | undefined
  async function signUp(email: string, password: string, origin: string) {
    if (site !== 'portal') throw new ApiError('FORBIDDEN')
    const normalizedEmail = email.trim().toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) || normalizedEmail.length > 254 || password.length < 10) {
      throw new ApiError('VALIDATION_FAILED')
    }
    const parsedOrigin = new URL(origin)
    if (parsedOrigin.protocol !== 'https:' && parsedOrigin.hostname !== 'localhost' && parsedOrigin.hostname !== '127.0.0.1') {
      throw new ApiError('FORBIDDEN')
    }
    const auth = client().auth
    const { data: current } = await auth.getSession()
    if (current.session) throw new ApiError('FORBIDDEN')
    const { data, error } = await auth.signUp({ email: normalizedEmail, password,
      options: { emailRedirectTo: new URL('/signup/doctor', parsedOrigin).href } })
    if (error) throw new ApiError('FORBIDDEN')
    if (data.session || data.user?.email_confirmed_at) {
      await auth.signOut({ scope: 'local' })
      throw new ApiError('FORBIDDEN')
    }
    return { confirmationRequired: true as const }
  }
  async function signIn(email: string, password: string) {
    if (site !== 'portal') throw new ApiError('FORBIDDEN')
    const { error } = await client().auth.signInWithPassword({ email: email.trim().toLowerCase(), password })
    if (error) throw new ApiError('FORBIDDEN')
    const { data, error: userError } = await client().auth.getUser()
    if (userError || !data.user?.email_confirmed_at || data.user.is_anonymous) {
      await client().auth.signOut({ scope: 'local' })
      throw new ApiError('FORBIDDEN')
    }
    return { confirmed: true as const }
  }
  async function resumeEmailConfirmation(fragment: string) {
    if (site !== 'portal') throw new ApiError('FORBIDDEN')
    const session = doctorSignupSessionFromFragment(fragment)
    if (!session) throw new ApiError('UNAUTHENTICATED')
    const { error } = await client().auth.setSession(session)
    if (error) throw new ApiError('UNAUTHENTICATED')
    const { data, error: userError } = await client().auth.getUser()
    if (userError || !data.user?.email_confirmed_at || data.user.is_anonymous) {
      await client().auth.signOut({ scope: 'local' })
      throw new ApiError('FORBIDDEN')
    }
    return { confirmed: true as const }
  }
  async function getContext(): Promise<DoctorEnrollmentContext> {
    if (site !== 'portal') throw new ApiError('FORBIDDEN')
    confirmed = undefined
    const { data, error } = await client().functions.invoke('a-doctor-enrollment-context', { method: 'GET' })
    if (error || !data || !data.identity || !uuid.test(data.identity.userId) ||
        !uuid.test(data.identity.loginId) || typeof data.identity.email !== 'string' ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.identity.email) ||
        data.identity.phone !== null || data.identity.phoneVerified !== false || data.emailOnlyEnabled !== true ||
        !Array.isArray(data.hospitals) || data.hospitals.some((hospital: unknown) => {
          if (!hospital || typeof hospital !== 'object') return true
          const item = hospital as Record<string, unknown>
          return typeof item.id !== 'string' || !uuid.test(item.id) ||
            typeof item.name !== 'string' || !item.name.trim()
        }) || typeof data.consentVersion !== 'string' || !data.consentVersion.trim()) {
      throw failure(data?.code)
    }
    confirmed = structuredClone(data as DoctorEnrollmentContext)
    return data as DoctorEnrollmentContext
  }

  async function complete(input: DoctorEnrollmentCompleteInput) {
    if (site !== 'portal') throw new ApiError('FORBIDDEN')
    const { enrollmentId, qualification, specialty, yearsExperience, workplace, verificationConsent } = input
    const { data, error } = await client().functions.invoke('a-doctor-enrollment', { body: {
      enrollmentId, qualification, specialty, yearsExperience, workplace, verificationConsent,
      ...(workplace === 'hospital' ? { hospitalId: input.hospitalId, department: input.department } : {}),
    } })
    const affiliationStatus = workplace === 'hospital' ? 'pending' as const : 'not_requested' as const
    if (error || data?.licenceStatus !== 'pending' || data.affiliationStatus !== affiliationStatus) {
      throw new ApiError('FORBIDDEN')
    }
    return { licenceStatus: 'pending' as const, affiliationStatus }
  }

  async function stage(input: DoctorEvidenceInput): Promise<{ enrollmentId: string }> {
    if (site !== 'portal') throw new ApiError('FORBIDDEN')
    if (!confirmed || input.verificationConsent !== true)
      throw new ApiError('FORBIDDEN')
    const body = new FormData()
    body.set('consentVersion', confirmed.consentVersion)
    body.set('expectedLoginId', confirmed.identity.loginId)
    body.set('professionalNumber', input.registrationNumber.trim().toUpperCase())
    body.set('professionalName', input.fullName.trim())
    body.set('qualification', input.qualification.trim())
    body.set('specialty', input.specialty.trim())
    body.set('yearsExperience', String(input.yearsExperience))
    body.set('verificationConsent', 'true')
    body.set('workplace', input.workplace)
    body.set('hospitalId', input.workplace === 'hospital' ? input.hospitalId ?? '' : '')
    body.set('department', input.workplace === 'hospital' ? input.department ?? '' : '')
    body.set('photo', input.documents.photo)
    body.set('licence', input.documents.licence)
    body.set('degree', input.documents.degree)
    const { data, error } = await client().functions.invoke('a-doctor-enrollment', { body })
    if (error || typeof data?.enrollmentId !== 'string' || !uuid.test(data.enrollmentId)) {
      throw failure(data?.code)
    }
    return { enrollmentId: data.enrollmentId }
  }

  // Continue only an already confirmed Auth session. Do not call a_finish_login
  // or treat the applicant as an active doctor.
  async function continueConfirmed() {
    if (site !== 'portal') throw new ApiError('FORBIDDEN')
    confirmed = undefined
    const { data, error } = await client().auth.getUser()
    const user = data.user
    if (error || !user?.email_confirmed_at || user.is_anonymous)
      throw new ApiError('FORBIDDEN')
    const context = await getContext()
    if (context.identity.userId !== user.id || context.emailOnlyEnabled !== true ||
        context.identity.email !== user.email?.trim().toLowerCase()) {
      confirmed = undefined
      throw new ApiError('FORBIDDEN')
    }
    return context
  }
  return { signUp, signIn, resumeEmailConfirmation, getContext, continueConfirmed, stage, complete }
}
