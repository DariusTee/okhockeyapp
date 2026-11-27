import { DatabaseSync, backup } from 'node:sqlite'
import { constants, copyFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs'
import { resolve, join, dirname } from 'node:path'
import { openDb, tx } from './db.mjs'

const [action, filename] = process.argv.slice(2)
const environment = process.env.APP_ENV
const live = process.env.DATABASE_PATH
if (!['development', 'production'].includes(environment) || !live || !filename ||
    !['export', 'export-sports', 'import'].includes(action) || resolve(live) === resolve(filename))
  throw Error('Aufruf: APP_ENV und DATABASE_PATH setzen. transfer.mjs export|export-sports|import DATEI')

function validate(db) {
  if (db.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok' ||
      db.prepare('PRAGMA foreign_key_check').get()) throw Error('SQLite-Integritätsprüfung fehlgeschlagen.')
  for (const table of ['users','devices','sessions','deliveries','subscriptions','favorites','games','competitions','operations'])
    db.prepare('SELECT 1 FROM ' + table + ' LIMIT 1').get()
  return db.prepare("SELECT data FROM operations WHERE name='environment'").get()?.data
}

const importing = action === 'import'
const source = new DatabaseSync(importing ? filename : live, { readOnly: true })
const work = mkdtempSync(join(dirname(resolve(live)), 'transfer-'))
try {
  const owner = validate(source)
  if (owner !== environment && !(importing && owner === 'sports'))
    throw Error('Die Datei gehört zu einer anderen Umgebung. Für einen Umzug von Testdaten export-sports verwenden.')
  const stage = join(work, 'snapshot.sqlite')
  if (action === 'export-sports') {
    const clean = openDb(stage)
    try {
      clean.prepare('ATTACH DATABASE ? AS original').run(resolve(live))
      tx(clean, () => {
        clean.exec('DELETE FROM competitions; INSERT INTO competitions SELECT * FROM original.competitions; INSERT INTO games SELECT * FROM original.games')
        clean.prepare("UPDATE operations SET data='sports' WHERE name='environment'").run()
      })
    } finally { clean.close() }
  } else {
    await backup(source, stage)
  }
  const snapshot = new DatabaseSync(stage)
  try {
    validate(snapshot)
    if (importing) {
      if (existsSync(live)) {
        const target = new DatabaseSync(live, { readOnly: true })
        try { if (validate(target) !== environment) throw Error('Zieldatenbank gehört zu einer anderen Umgebung.') }
        finally { target.close() }
      }
      snapshot.prepare("UPDATE operations SET data=? WHERE name='environment'").run(environment)
      // SQLite Online Backup replaces the target in a database transaction (including WAL).
      await backup(snapshot, resolve(live))
    }
  } finally { snapshot.close() }
  if (!importing) copyFileSync(stage, filename, constants.COPYFILE_EXCL)
  console.log('SQLite-Transfer abgeschlossen:', action, filename)
} finally {
  source.close()
  rmSync(work, { recursive: true, force: true })
}
