import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Site } from '../../contract/enums'

export type GetClient = () => SupabaseClient
export type SupabaseAdapter<T> = (getClient: GetClient) => T

export function clientFor(site: Site, url?: string, anonKey?: string): GetClient {
  let client: SupabaseClient | undefined
  return () => {
    if (!url || !anonKey) throw new Error('Supabase configuration is incomplete.')
    client ??= createClient(url, anonKey, {
      auth: { storageKey: `carelink-${site}-auth`, detectSessionInUrl: false },
    })
    return client
  }
}
