import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Site } from '../../contract/enums'

export type GetClient = () => SupabaseClient
export type SupabaseAdapter<T> = (getClient: GetClient) => T

const storageKey = (site: Site) => `carelink-${site}-auth`

// Storage changes can invalidate a screen, never authorize one.
export function watchLoginRemoval(site: Site, clear: () => void) {
  function changed(event: StorageEvent) {
    if (event.storageArea !== window.localStorage) return
    if (event.key === null) return clear()
    if (event.key !== storageKey(site)) return
    if (!event.newValue) return clear()
    try {
      const previous = event.oldValue && JSON.parse(event.oldValue)?.user?.id
      const next = JSON.parse(event.newValue)?.user?.id
      if (!previous || previous !== next) clear()
    } catch { clear() }
  }
  window.addEventListener('storage', changed)
  return () => window.removeEventListener('storage', changed)
}

export function clientFor(site: Site, url?: string, anonKey?: string): GetClient {
  let client: SupabaseClient | undefined
  return () => {
    if (!url || !anonKey) throw new Error('Supabase configuration is incomplete.')
    client ??= createClient(url, anonKey, {
      auth: { storageKey: storageKey(site), detectSessionInUrl: false },
    })
    return client
  }
}

// The no-role contact verification screen must not share the normal portal
// session. Its in-memory session can authenticate only Supabase Auth requests;
// the app's role/session guard never sees it and no data API uses this client.
export function preEnrollmentAuthClientFor(url?: string, anonKey?: string): GetClient {
  let client: SupabaseClient | undefined
  return () => {
    if (!url || !anonKey) throw new Error('Supabase configuration is incomplete.')
    client ??= createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    })
    return client
  }
}

// Each controlled enrollment screen gets a fresh in-memory client. Native
// recovery fragments are consumed explicitly by that screen, not by the
// ordinary role-protected client or the unrelated phone verification page.
export function controlledPatientAuthClientFor(url?: string, anonKey?: string): GetClient {
  let client: SupabaseClient | undefined
  return () => {
    if (!url || !anonKey) throw new Error('Supabase configuration is incomplete.')
    client ??= createClient(url, anonKey, {
      auth: {
        storageKey: 'carelink-controlled-patient-enrollment',
        persistSession: false, autoRefreshToken: false, detectSessionInUrl: false,
        flowType: 'implicit',
      },
    })
    return client
  }
}

// Doctor enrollment uses a confirmed email identity before any CareLink role
// exists. Keep this temporary Auth session away from the normal role client.
export function doctorEnrollmentAuthClientFor(url?: string, anonKey?: string): GetClient {
  let client: SupabaseClient | undefined
  return () => {
    if (!url || !anonKey) throw new Error('Supabase configuration is incomplete.')
    client ??= createClient(url, anonKey, {
      auth: { storageKey: 'carelink-doctor-enrollment', persistSession: false,
        autoRefreshToken: false, detectSessionInUrl: false, flowType: 'implicit' },
    })
    return client
  }
}

// Doctor password recovery proves ownership through Supabase's native,
// expiring email recovery link. Keep its temporary Auth session out of the
// ordinary Portal session and disable implicit URL handling in the client.
export function doctorPasswordRecoveryClientFor(url?: string, anonKey?: string): GetClient {
  let client: SupabaseClient | undefined
  return () => {
    if (!url || !anonKey) throw new Error('Supabase configuration is incomplete.')
    client ??= createClient(url, anonKey, {
      auth: {
        storageKey: 'carelink-doctor-password-recovery',
        persistSession: false, autoRefreshToken: false, detectSessionInUrl: false,
        flowType: 'implicit',
      },
    })
    return client
  }
}
