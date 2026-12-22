import { createGateway, mockProvider, openAiProvider, readConfig } from './gateway.ts'

async function run() {
  const config = readConfig(process.env)
  const gateway = createGateway(config, config.provider === 'openai' ? openAiProvider(config) : mockProvider)
  const result = await gateway(process.argv[2] ?? '{}')
  // This standalone demo prints only synthetic section references or safe codes.
  process.stdout.write(JSON.stringify(result, null, 2) + '\n')
  if (!result.ok) process.exitCode = 1
}
run().catch(() => { process.stderr.write('AI demo unavailable. Check local configuration.\n'); process.exitCode = 1 })
