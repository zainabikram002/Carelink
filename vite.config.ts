import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { dataConfig } from './src/data/config.ts'

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, import.meta.dirname, 'VITE_')
  const data = dataConfig(env, command === 'serve')
  return {
    define: { 'import.meta.env.VITE_DATA_MODE': JSON.stringify(data.mode) },
    envDir: import.meta.dirname,
    plugins: [react()],
    css: { postcss: import.meta.dirname },
    server: {
      host: '127.0.0.1',
      fs: {
        allow: ['apps', 'src', 'node_modules'].map(dir => resolve(import.meta.dirname, dir)),
      },
    },
  }
})
