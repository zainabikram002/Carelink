type Env = {
  VITE_DATA_MODE?: string
  VITE_SUPABASE_URL?: string
  VITE_SUPABASE_ANON_KEY?: string
}

function isPublicKey(key: string): boolean {
  if (/^sb_publishable_[\w-]+$/.test(key)) return true
  const parts = key.split('.')
  const payload = parts[1]
  if (parts.length !== 3 || !payload) return false
  try {
    return JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))).role === 'anon'
  } catch {
    return false
  }
}

// Called before Vite bundles any client environment variables.
export function dataConfig(env: Env, development: boolean) {
  const mode = development ? env.VITE_DATA_MODE || 'mock' : 'supabase'
  if (mode !== 'mock' && mode !== 'supabase') {
    throw new Error('VITE_DATA_MODE must be mock or supabase.')
  }
  const url = env.VITE_SUPABASE_URL
  const key = env.VITE_SUPABASE_ANON_KEY
  if (key && !isPublicKey(key)) throw new Error('Only a public Supabase key is allowed.')
  if (url) {
    if (!URL.canParse(url)) throw new Error('Invalid Supabase URL.')
    const { protocol, hostname, username, password, search, hash, pathname } = new URL(url)
    const local = development && ['localhost', '127.0.0.1'].includes(hostname)
    if ((protocol !== 'https:' && !(local && protocol === 'http:')) ||
        username || password || search || hash || pathname !== '/') {
      throw new Error('Expected a Supabase HTTPS origin or local development URL.')
    }
  }
  return { mode, configured: Boolean(url && key) } as const
}
