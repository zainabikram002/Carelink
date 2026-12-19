import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { dataConfig } from './src/data/config.ts'

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, import.meta.dirname, 'VITE_')
  const data = dataConfig(env, command === 'serve')
  const origin = env.VITE_SUPABASE_URL && new URL(env.VITE_SUPABASE_URL).origin
  const connections = origin ? ` ${origin} ${origin.replace(/^http/, 'ws')}` : ''
  return {
    cacheDir: process.env.CARELINK_SETUP_TEST === '1'
      ? resolve(import.meta.dirname, 'node_modules/.vite-setup', mode) : undefined,
    define: { 'import.meta.env.VITE_DATA_MODE': JSON.stringify(data.mode) },
    envDir: import.meta.dirname,
    // Keep small fonts and images on the site's own origin under the production CSP.
    build: { assetsInlineLimit: 0 },
    plugins: [react(), {
      name: 'carelink-netlify-headers',
      apply: 'build',
      generateBundle() {
        this.emitFile({
          type: 'asset',
          fileName: '_headers',
          source: [
            '/*',
            `  Content-Security-Policy: default-src 'self'; script-src 'self'; connect-src 'self'${connections}; frame-ancestors 'none'; object-src 'none'; base-uri 'self'`,
            '  X-Frame-Options: DENY',
            '  Referrer-Policy: no-referrer',
            '  Strict-Transport-Security: max-age=31536000',
            '',
          ].join('\n'),
        })
      },
    }],
    css: { postcss: import.meta.dirname },
    server: {
      host: '127.0.0.1',
      fs: {
        allow: ['apps', 'src', 'node_modules'].map(dir => resolve(import.meta.dirname, dir)),
      },
    },
  }
})
