import { createHandler, isLocalSupabase, readConfig } from './core.ts'

// Hosted instances remain disabled, even if a demo flag is accidentally set.
const env = Deno.env.toObject()
const config = isLocalSupabase(env) ? readConfig(env) : { enabled: false, provider: 'mock' as const }
Deno.serve(createHandler(config))
