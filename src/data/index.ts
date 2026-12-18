import type { Api } from '../contract/api'
import type { Site } from '../contract/enums'
import { dataConfig } from './config'

const url = import.meta.env.VITE_SUPABASE_URL
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY
export const data = dataConfig({
  VITE_DATA_MODE: import.meta.env.VITE_DATA_MODE,
  VITE_SUPABASE_URL: url,
  VITE_SUPABASE_ANON_KEY: anonKey,
}, import.meta.env.DEV)

const site: Site = import.meta.env.MODE === 'admin' ? 'admin' : 'portal'

export const api: Api = import.meta.env.DEV && data.mode === 'mock'
  ? (await import('./mock')).createMockApi()
  : (await import('./supabase')).createSupabaseApi(site, url, anonKey)
