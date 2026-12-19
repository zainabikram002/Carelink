import { dictionary } from 'npm:@zxcvbn-ts/language-common@3.0.4'
import { accountSetup } from './setup.ts'

Deno.serve(accountSetup({
  url: Deno.env.get('SUPABASE_URL')!,
  publicKey: Deno.env.get('SUPABASE_ANON_KEY')!,
  serviceKey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  portal: Deno.env.get('CARELINK_PORTAL_ORIGIN')!,
  admin: Deno.env.get('CARELINK_ADMIN_ORIGIN')!,
  enabled: Deno.env.get('CARELINK_LOCAL_MAILPIT') === 'true',
  common: new Set(dictionary.passwords.slice(0, 1000).map((p: string) => p.toLowerCase())),
}))
