import type { Api } from '../../contract/api'
import type { Site } from '../../contract/enums'
import { supabaseA } from './a'
import { supabaseB } from './b'
import { supabaseC } from './c'
import { supabaseD } from './d'
import { clientFor, watchLoginRemoval } from './client'

export function createSupabaseWorkspace(site: Site, url?: string, anonKey?: string) {
  const client = clientFor(site, url, anonKey)
  const core = supabaseA(client, site)
  const api: Api = { ...core.api, ...supabaseB(client), ...supabaseC(client), ...supabaseD(client) }
  return { ...core, api, watchLoginRemoval: (clear: () => void) => watchLoginRemoval(site, clear) }
}

export function createSupabaseApi(site: Site, url?: string, anonKey?: string): Api {
  return createSupabaseWorkspace(site, url, anonKey).api
}
