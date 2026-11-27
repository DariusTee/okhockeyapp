import { defineConfig, loadEnv } from 'vite'
export default defineConfig(({ mode }) => {
  const target = process.env.DEV_PROXY_URL || loadEnv(mode, process.cwd(), '').DEV_PROXY_URL
  return { server: { proxy: target ? { '/v1': target, '/health': target, '/ready': target } : undefined } }
})
