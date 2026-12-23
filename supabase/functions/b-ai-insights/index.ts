import { createHandler, isLocalSupabase, readConfig } from './core.ts'
import { createHostedHandler, hostedDependencies, readHostedConfig } from './hosted.ts'

const env = Deno.env.toObject()
if (isLocalSupabase(env)) Deno.serve(createHandler(readConfig(env)))
else {
  const config=readHostedConfig(env)
  Deno.serve(createHostedHandler(config,hostedDependencies(config,env.SUPABASE_URL??'',env.SUPABASE_ANON_KEY??'',env.SUPABASE_SERVICE_ROLE_KEY??'')))
}
