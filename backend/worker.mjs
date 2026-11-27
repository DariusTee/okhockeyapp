import { setTimeout as sleep } from 'node:timers/promises'
import { openDb, scheduleAlerts } from './db.mjs'
import { tick, syncCompetition } from './sync.mjs'
import { catalog, adapters } from './sources/index.mjs'
import { deliver } from './push.mjs'
import { sourceStats } from './upstream.mjs'
const db = openDb()
if (process.argv.includes('--once')) {
  const active = catalog.filter((c) => adapters[c.source])
  let failures = 0
  for (let i = 0; i < active.length; i += 3) {
    const results = await Promise.all(
      active.slice(i, i + 3).map((c) => syncCompetition(db, c)),
    )
    failures += results.filter((ok) => !ok).length
  }
  console.log(
    `Spielplanimport: ${active.length - failures} erfolgreich, ${failures} fehlgeschlagen.`,
  )
  if (failures) process.exitCode = 1
} else {
  db.prepare("INSERT OR REPLACE INTO operations VALUES('worker',0,'{}')").run()
  let running = true
  for (const sig of ['SIGINT', 'SIGTERM'])
    process.on(sig, () => {
      running = false
    })
  let cleanup = 0
  while (running) {
    try {
      await tick(db)
      scheduleAlerts(db)
      await deliver(db)
      db.prepare(
        "UPDATE operations SET updated=?,data=? WHERE name='worker'",
      ).run(Date.now(), JSON.stringify(sourceStats()))
      if (Date.now() > cleanup) {
        const now = Date.now()
        for (const table of ['sessions', 'limits', 'resets'])
          db.prepare('DELETE FROM ' + table + ' WHERE expires<=?').run(now)
        db.prepare('DELETE FROM deliveries WHERE created<?').run(now - 86400000)
        cleanup = now + 3600000
      }
    } catch (e) {
      console.error('Worker', e.message)
    }
    if (running) await sleep(1500)
  }
}
db.close()
