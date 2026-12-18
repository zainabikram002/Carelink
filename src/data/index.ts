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

export const site: Site = import.meta.env.MODE === 'admin' ? 'admin' : 'portal'

const workspace = import.meta.env.DEV && data.mode === 'mock'
  ? (await import('./mock')).createMockWorkspace(site, typeof window === 'undefined' ? undefined : window.sessionStorage)
  : null

const live = workspace ? null : (await import('./supabase')).createSupabaseWorkspace(site, url, anonKey)
export const demo = workspace?.demo
export const api: Api = workspace?.api ?? live!.api
// Login activity never renews a doctor's separate patient-access session.
export const refreshLogin = async () => demo ? demo.touch() : live!.refreshLogin()
