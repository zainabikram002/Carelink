import { dictionary } from 'npm:@zxcvbn-ts/language-common@3.0.4'
import { loginGuard } from './login.ts'

const common = new Set(dictionary.passwords.slice(0, 1000).map((p: string) => p.toLowerCase()))
Deno.serve(loginGuard({
  url: Deno.env.get('SUPABASE_URL')!,
  publicKey: Deno.env.get('SUPABASE_ANON_KEY')!,
  serviceKey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  portal: Deno.env.get('CARELINK_PORTAL_ORIGIN')!,
  admin: Deno.env.get('CARELINK_ADMIN_ORIGIN')!,
  common,
}))
