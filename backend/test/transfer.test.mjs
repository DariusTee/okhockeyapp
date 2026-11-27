import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { openDb } from '../db.mjs'

test('Vollexport mit WAL, Umgebungsgrenze und Übernahme ausschließlich der Sportdaten', t => {
  const directory = mkdtempSync(join(tmpdir(),'okhockey-test-'))
  const local = join(directory,'local.sqlite'), prod = join(directory,'prod.sqlite')
  const full = join(directory,'full.sqlite'), sports = join(directory,'sports.sqlite')
  const db = openDb(local)
  t.after(() => { db.close(); rmSync(directory, {recursive:true,force:true}) })
  db.exec("INSERT OR REPLACE INTO operations VALUES('environment',0,'development'); INSERT INTO users(id,email,password) VALUES('test','test@example.invalid','fixture'); UPDATE competitions SET updated=42")
  function run(env, path, command, file, expected = 0) {
    const result = spawnSync(process.execPath,[fileURLToPath(new URL('../transfer.mjs',import.meta.url)),command,file],
      {env:{...process.env,APP_ENV:env,DATABASE_PATH:path},encoding:'utf8'})
    assert.equal(result.status, expected, result.stderr)
  }
  run('development',local,'export',full)
  run('production',prod,'import',full,1)
  const restored = join(directory,'restored.sqlite')
  run('development',restored,'import',full)
  const check = new DatabaseSync(restored)
  assert.equal(check.prepare('SELECT count(*) AS n FROM users').get().n,1)
  check.close()
  run('development',local,'export-sports',sports)
  run('production',prod,'import',sports)
  const clean = new DatabaseSync(prod)
  assert.equal(clean.prepare('SELECT count(*) AS n FROM users').get().n,0)
  assert.equal(clean.prepare('SELECT min(updated) AS stamp FROM competitions').get().stamp,42)
  assert.equal(clean.prepare("SELECT data FROM operations WHERE name='environment'").get().data,'production')
  clean.close()
})
