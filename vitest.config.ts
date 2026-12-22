import { configDefaults, defineConfig } from 'vitest/config'
import { globSync, readFileSync } from 'node:fs'

export default defineConfig({
  test: {
    include: ['tests/**/*.test.{ts,tsx}', 'src/**/*.test.{ts,tsx}'],
    // These are executed by Node in the team runner, not Vitest.
    exclude: [
      ...configDefaults.exclude, // do not run installed packages' own tests
      ...globSync('src/areas/{doctor,booking}/**/*.test.ts', { exclude: ['**/node_modules/**'] })
        .filter(file => readFileSync(file, 'utf8').includes('node:test'))
        .map(file => file.replaceAll('\\', '/')),
    ],
  },
})
