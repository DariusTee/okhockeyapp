import { loadEnvFile } from 'node:process'
import { fileURLToPath } from 'node:url'

// Existing environment variables take precedence.
loadEnvFile(fileURLToPath(new URL('./defaults.env', import.meta.url)))
export function probeOrigin() {
  return process.env.INTERNAL_API_URL || `http://${process.env.API_PROBE_HOST}:${process.env.PORT}`
}
