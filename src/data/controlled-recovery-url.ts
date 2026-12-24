export const controlledPatientEnrollmentPath = '/signup/patient'

/** Only the native recovery callback is accepted; no token is stored or logged. */
export function recoverySessionFromFragment(fragment: string) {
  const params = new URLSearchParams(fragment.replace(/^#/, ''))
  const access_token = params.get('access_token')
  const refresh_token = params.get('refresh_token')
  return params.get('type') === 'recovery' && access_token && refresh_token
    ? { access_token, refresh_token }
    : null
}

/** Native Supabase email-confirmation callback for a newly-created identity. */
export function signupSessionFromFragment(fragment: string) {
  const params = new URLSearchParams(fragment.replace(/^#/, ''))
  const access_token = params.get('access_token')
  const refresh_token = params.get('refresh_token')
  return params.get('type') === 'signup' && access_token && refresh_token
    ? { access_token, refresh_token }
    : null
}

export function hasAuthFragment(fragment: string) {
  const params = new URLSearchParams(fragment.replace(/^#/, ''))
  return ['access_token', 'refresh_token', 'error', 'error_code', 'error_description', 'type'].some(key => params.has(key))
}
