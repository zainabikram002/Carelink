import type { ModuleA } from '../../contract/api'
import { siteRoles, type Site } from '../../contract/enums'
import { ApiError, errorMessages, type ErrorCode } from '../../contract/errors'
import { emergencyDeclaration } from '../../contract/schemas'
import type { Notification, OrgType, RecordType, RoleContext, Session } from '../../contract/types'
import type { GetClient } from './client'
import { pendingA } from '../pending'

type Result = { data: unknown; error: { message?: string } | null }

const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
type EmergencyState = { sessionId: string; eventId: string } & (
  | { status: 'closed'; workplaceId: string; maskedRef: string
      noteStatus: 'required' | 'submitted' | 'overdue'; noteDueAt: string }
  | { status: 'active'; level: 'summary' | 'shared' | 'private'; privateCategory: RecordType | null
      workplaceId: string; expiresAt: string }
)
export type AdminOperation =
  | { kind:'platform_setting'; key:'access_idle_minutes'|'emergency_minutes'|'evidence_mib'|'login_attempts';
      expectedValue:number; value:number; reason:string }
  | { kind:'organization_status'; organizationType:'hospital'|'laboratory'; organizationId:string;
      expectedStatus:'active'|'suspended'; status:'active'|'suspended'; reason:string }
  | { kind:'policy_version'; policyType:'terms'|'privacy'|'emergency'; expectedVersion:string|null;
      version:string; contentSha256:string; reason:string }
  | { kind:'investigation_close'; flagId:string; expectedResolvedAt:null; reason:string }

function failure(message?: unknown): ApiError {
  return new ApiError(typeof message === 'string' && Object.hasOwn(errorMessages, message)
    ? message as ErrorCode : 'FORBIDDEN')
}

function result<T>({ data, error }: Result): T {
  if (error) throw failure(error.message)
  return data as T
}

export function supabaseA(client: GetClient, site: Site) {
  async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
    return result<T>(await client().rpc(name, args))
  }

  async function session(refresh = false): Promise<Session | null> {
    const auth = client().auth
    const local = await auth.getSession()
    if (local.error || !local.data.session) return null
    try {
      const s = await rpc<Session>('a_session_state', { website: site, refresh_idle: refresh })
      if (s && s.active.userId === local.data.session.user.id &&
          s.active.accountStatus === 'active' && Date.parse(s.expiresAt) > Date.now() &&
          s.roles.includes(s.active.role) && s.roles.every(role => siteRoles[site].some(r => r === role))) {
        return s
      }
    } catch (e) {
      if (!(e instanceof ApiError)) throw e
    }
    await auth.signOut({ scope: 'local' })
    return null
  }

  async function setup(action: string, input: Record<string, string>) {
    const { data, error } = await client().functions.invoke('a-account-setup', { body: { action, site, ...input } })
    if (error || data?.ok !== true) throw failure(data?.code)
  }

  const auth: ModuleA['auth'] = {
    ...pendingA.auth,
    requestPasswordReset: email => setup('recover', { email }),
    resetPassword: (code, password) => setup('complete', { code: code.trim(), password }),
    async signIn(email, password, role) {
      if (!siteRoles[site].some(r => r === role)) throw new ApiError('UNAUTHENTICATED')
      const db = client()
      const { data, error } = await db.functions.invoke('a-login-guard', {
        body: { email, password, role, site },
      })
      if (error || !data) throw new ApiError('UNAUTHENTICATED')
      if (data.code) throw failure(data.code)
      if (!data.access_token || !data.refresh_token) throw new ApiError('UNAUTHENTICATED')
      const granted = await db.auth.setSession(data)
      if (granted.error) throw new ApiError('UNAUTHENTICATED')
      const s = await session()
      if (!s || s.active.role !== role) {
        await db.auth.signOut({ scope: 'local' })
        throw new ApiError('UNAUTHENTICATED')
      }
      return s
    },
    getSession: () => session(),
    async signOut() {
      const ended = await rpc('a_end_login').then(() => true, () => false)
      const response = await client().auth.signOut({ scope: 'local' })
      if (!ended || response.error) throw new ApiError('UNAUTHENTICATED')
    },
    resolveActiveRole: role => rpc<RoleContext>('resolve_active_role', { role }),
    switchRoleContext: (role, ctx_type, ctx_id) => rpc('switch_role_context', { role, ctx_type, ctx_id }),
    recordConsent: (user_id, type, version) => rpc('record_consent', { user_id, type, version }),
  }

  const api: ModuleA = {
    auth,
    verification: {
      provisionOrgUser: (org_type, org_id, email) => rpc('provision_org_user', { org_type, org_id, email }),
      setAccountStatus: (user_id, status, reason) => rpc('set_account_status', { user_id, status, reason }),
      reviewVerification: (kind, id, decision, note) => rpc('review_verification', { kind, id, decision, note }),
    },
    access: {
      ...pendingA.access,
      requestAccess: (patient_ref, type, reason, ctx) => rpc('request_access', { patient_ref, type, reason, ctx }),
      touchSession: session_id => rpc('touch_session', { session_id }),
      endAccessSession: session_id => rpc('end_access_session', { session_id }),
      async openEmergency(payload) {
        const declaration = emergencyDeclaration.safeParse(payload)
        if (!declaration.success) throw new ApiError('VALIDATION_FAILED')
        const { error, data } = await client().functions.invoke('a-emergency-open', { body: declaration.data })
        if (error || !data || data.code) throw failure(data?.code)
        return data
      },
      expandEmergencyAccess: (session_id, level, reason) =>
        rpc('expand_emergency_access', { session_id, level, reason }),
      reviewEmergencyEvent: (id, outcome, note) => rpc('review_emergency_event', { id, outcome, note }),
    },
    healthCard: {
      issueHealthCardToken: patient_id => rpc('issue_health_card_token', { patient_id }),
      revokeHealthCardToken: id => rpc('revoke_health_card_token', { id }),
      resolveHealthCardToken: token => rpc('resolve_health_card_token', { token }),
    },
    audit: {
      verifyAuditChain: (from, to) => rpc('verify_audit_chain', { from, to }),
    },
    notifications: {
      async list() {
        const response = await client().from('notifications')
          .select('id,title,body,entityType:entity_type,entityId:entity_id,createdAt:created_at,readAt:read_at')
          .order('created_at', { ascending: false })
        return result<Notification[]>(response)
      },
      markNotificationRead: id => rpc('mark_notification_read', { id }),
      markAllNotificationsRead: () => rpc('mark_all_notifications_read'),
    },
  }
  async function confirmPassword(password: string, action:
    | { confirmSuspension: string }
    | { confirmPrivate: { sessionId: string; category: RecordType } }
    | { confirmAdminOperation: string }) {
    const admin = 'confirmSuspension' in action || 'confirmAdminOperation' in action
    if (!password || (admin ? site !== 'admin' : site !== 'portal')) throw new ApiError('REAUTH_REQUIRED')
    const db = client()
    const email = (await db.auth.getSession()).data.session?.user.email
    if (!email) throw new ApiError('UNAUTHENTICATED')
    const { error, data } = await db.functions.invoke('a-login-guard', {
      body: { site, role: admin ? 'main_admin' : 'doctor', email, password, ...action },
    })
    if (error || data?.confirmed !== true) {
      throw new ApiError(data?.code === 'RATE_LIMITED' ? 'RATE_LIMITED' : 'REAUTH_REQUIRED')
    }
    return 'result' in data ? data.result : undefined
  }
  const emergency = {
    async matchCareLinkId(id: string, confirmedPhone: string) {
      if (site !== 'portal') throw new ApiError('FORBIDDEN')
      if (!id?.trim() || !/^\+[1-9]\d{7,14}$/.test(confirmedPhone?.trim()))
        throw new ApiError('IDENTITY_MISMATCH')
      const match = await rpc<{code?:string; patientRef?:string; maskedRef?:string}>(
        'a_match_emergency_identity', { p_carelink_id: id.trim(), p_confirmed_phone: confirmedPhone.trim() })
      if (match?.code || !match?.patientRef || !uuid.test(match.patientRef) || !match.maskedRef) throw failure(match?.code)
      return { patientRef: match.patientRef, maskedRef: match.maskedRef }
    },
    async recover(p_session_id: string, expectedWorkplaceId?: string) {
      if (site !== 'portal' || !uuid.test(p_session_id)) throw new ApiError('FORBIDDEN')
      const state = await rpc<EmergencyState & {patientRef?:string}>('a_recover_emergency', { p_session_id })
      if (state?.sessionId !== p_session_id || !uuid.test(state.workplaceId) || !uuid.test(state.eventId) ||
          (expectedWorkplaceId !== undefined && expectedWorkplaceId !== state.workplaceId))
        throw new ApiError('FORBIDDEN')
      if (state.status === 'closed' && !('patientRef' in state)) return state
      if (state.status !== 'active' || !state.patientRef || !uuid.test(state.patientRef) ||
          !(Date.parse(state.expiresAt) > Date.now())) throw new ApiError('ACCESS_EXPIRED')
      return { ...state, patientRef: state.patientRef }
    },
    state: (session_id: string) => rpc<EmergencyState>('a_emergency_state', { session_id }),
    async expandPrivate(sessionId: string, category: RecordType, reason: string, password: string) {
      if (!sessionId || reason.trim().length < 20 || reason.trim().length > 1000) throw new ApiError('VALIDATION_FAILED')
      await confirmPassword(password, { confirmPrivate: { sessionId, category } })
      return api.access.expandEmergencyAccess(sessionId, 'private', reason)
    },
    async submitOutcome(event_id: string, note: string) {
      if (!note.trim() || note.length > 1000) throw new ApiError('VALIDATION_FAILED')
      await rpc<void>('a_submit_emergency_outcome', { event_id, note })
    },
  }
  const bookingMethods = new Set(['search_providers', 'list_appointment_slots', 'list_appointments',
    'book_appointment', 'cancel_appointment', 'set_appointment_outcome', 'upsert_availability', 'manage_hospital_slots'])
  // Hospital inbox RPCs are not part of the Portal transport.
  if (site === 'admin') {
    bookingMethods.add('c_list_hospital_booking_updates')
    bookingMethods.add('c_mark_hospital_booking_update_read')
  }
  async function bookingRpc(name: string, args?: Record<string, unknown>) {
    if (!bookingMethods.has(name)) throw new ApiError('FORBIDDEN')
    const { data, error } = await client().rpc(name, args ?? {})
    return { data, error }
  }
  const adminOperations = {
    getSettings: () => rpc<unknown[]>('a_admin_get_operation_settings'),
    getPolicies: () => rpc<unknown[]>('a_admin_get_operation_policies'),
    getInvestigation: (flagId: string) => rpc<unknown>('a_admin_get_investigation', { p_flag_id: flagId }),
    prepare: (operation: AdminOperation) => rpc<{ operationId: string; expiresAt: string }>(
      'a_prepare_admin_operation', { p_operation: operation }),
    confirm: (operationId: string, password: string) => confirmPassword(password,
      { confirmAdminOperation: operationId }),
  }
  return {
    api, emergency, bookingRpc, refreshLogin: () => session(true),
    adminOperations,
    inviteStaff: (org_type: OrgType, org_id: string, email: string) => setup('invite', { org_type, org_id, email }),
    confirmSuspension: (target: string, password: string) => confirmPassword(password, { confirmSuspension: target }),
  }
}
