import { DatabaseSync } from 'node:sqlite'
import { workerState } from './operations.mjs'

try {
  if (process.argv[2] === 'worker') {
    const db = new DatabaseSync(process.env.DATABASE_PATH, { readOnly: true })
    db.exec('PRAGMA busy_timeout=2500')
    const healthy = workerState(db).ok
    db.close()
    if (!healthy) process.exitCode = 1
  } else {
    const response = await fetch(
      'http://127.0.0.1:' + (process.env.PORT || 4173) + '/health',
      { signal: AbortSignal.timeout(3000) },
    )
    if (!response.ok || !(await response.json()).ok) process.exitCode = 1
  }
} catch {
  process.exitCode = 1
}
