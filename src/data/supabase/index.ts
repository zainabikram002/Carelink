import type { Api } from '../../contract/api'
import type { Site } from '../../contract/enums'
import { supabaseA } from './a'
import { supabaseB } from './b'
import { supabaseC } from './c'
import { supabaseD } from './d'
import { clientFor } from './client'

export function createSupabaseApi(site: Site, url?: string, anonKey?: string): Api {
  const client = clientFor(site, url, anonKey)
  return { ...supabaseA(client), ...supabaseB(client), ...supabaseC(client), ...supabaseD(client) }
}
