// Only Netlify builds require configured credentials. Offline builds test missing config too.
import process from 'node:process'
import { loadEnv } from 'vite'
import { dataConfig } from '../src/data/config.ts'

const env = loadEnv(process.argv[2], process.cwd(), 'VITE_')
if (!dataConfig(env, false).configured || env.VITE_DATA_MODE !== 'supabase' ||
    env.VITE_LOCAL_MAILPIT !== 'false' ||
    Object.keys(env).some(key => key.startsWith('VITE_D_LOCAL_') && env[key] !== 'false')) {
  throw new Error('Set the Supabase HTTPS origin and public key, select supabase mode and disable local rehearsals.')
}
