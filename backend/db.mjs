import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { catalog } from './sources/index.mjs'
export const types = [
  'upcoming',
  'start',
  'goal',
  'halftime',
  'end',
  'correction',
  'rescheduled',
]
export const labels = {
  upcoming: 'Spielbeginn in Kürze',
  start: 'Anpfiff',
  goal: 'Tor',
  halftime: 'Halbzeit',
  end: 'Spielende',
  correction: 'Ergebniskorrektur',
  rescheduled: 'Spielplan geändert',
}
const defaultFile = fileURLToPath(
  new URL('../runtime/hockey.sqlite', import.meta.url),
)
export function openDb(file = process.env.DATABASE_PATH || defaultFile) {
  if (file !== ':memory:')
    mkdirSync(dirname(resolve(file)), { recursive: true })
  const db = new DatabaseSync(file)
  const environment = process.env.APP_ENV
  if (environment) {
    try {
      if (!['development', 'production'].includes(environment)) throw Error('Ungültige APP_ENV')
      db.exec('PRAGMA busy_timeout=10000; CREATE TABLE IF NOT EXISTS operations(name TEXT PRIMARY KEY,updated INTEGER NOT NULL,data TEXT NOT NULL)')
      db.prepare("INSERT OR IGNORE INTO operations VALUES('environment',?,?)").run(Date.now(), environment)
      if (db.prepare("SELECT data FROM operations WHERE name='environment'").get().data !== environment)
        throw Error('Datenbank und APP_ENV gehören zu unterschiedlichen Umgebungen.')
    } catch (error) { db.close(); throw error }
  }
  db.exec(`PRAGMA busy_timeout=10000; PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA secure_delete=ON;
    CREATE TABLE IF NOT EXISTS competitions(id TEXT PRIMARY KEY,data TEXT NOT NULL,rankings TEXT,scorers TEXT,updated INTEGER,error INTEGER,statsDue INTEGER DEFAULT 0,due INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS games(id TEXT PRIMARY KEY,competition TEXT NOT NULL REFERENCES competitions(id),kickoff TEXT,status TEXT,data TEXT NOT NULL,detail TEXT,detailAt INTEGER,detailDue INTEGER,revision INTEGER DEFAULT 0,visible INTEGER DEFAULT 1);
    CREATE INDEX IF NOT EXISTS game_calendar ON games(visible,kickoff);
    CREATE INDEX IF NOT EXISTS game_competition ON games(competition,kickoff);
    CREATE INDEX IF NOT EXISTS game_details ON games(detailDue);
    CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,password TEXT NOT NULL,theme TEXT DEFAULT 'system');
    CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY,user TEXT REFERENCES users(id) ON DELETE CASCADE,expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS resets(hash TEXT PRIMARY KEY,user TEXT UNIQUE REFERENCES users(id) ON DELETE CASCADE,expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS favorites(user TEXT REFERENCES users(id) ON DELETE CASCADE,scope TEXT,target TEXT,label TEXT,PRIMARY KEY(user,scope,target));
    CREATE TABLE IF NOT EXISTS subscriptions(user TEXT REFERENCES users(id) ON DELETE CASCADE,scope TEXT,target TEXT,events TEXT NOT NULL,PRIMARY KEY(user,scope,target));
    CREATE INDEX IF NOT EXISTS subscriptions_target ON subscriptions(target,scope);
    CREATE TABLE IF NOT EXISTS devices(token TEXT PRIMARY KEY,platform TEXT NOT NULL,session TEXT REFERENCES sessions(hash) ON DELETE CASCADE);
    CREATE TABLE IF NOT EXISTS deliveries(id INTEGER PRIMARY KEY,token TEXT REFERENCES devices(token) ON DELETE CASCADE,eventKey TEXT,game TEXT,kind TEXT,title TEXT,body TEXT,due INTEGER,attempts INTEGER DEFAULT 0,created INTEGER NOT NULL,UNIQUE(token,eventKey));
    CREATE INDEX IF NOT EXISTS deliveries_due ON deliveries(due);
    CREATE TABLE IF NOT EXISTS reminders(game TEXT,kickoff TEXT,PRIMARY KEY(game,kickoff));
    CREATE TABLE IF NOT EXISTS limits(key TEXT PRIMARY KEY,count INTEGER NOT NULL,expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS operations(name TEXT PRIMARY KEY,updated INTEGER NOT NULL,data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS import_errors(competition TEXT NOT NULL,part TEXT NOT NULL,PRIMARY KEY(competition,part));
  `)
  tx(db, () => {
    const put = db.prepare(
      'INSERT INTO competitions(id,data) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data',
    )
    for (const c of catalog) put.run(c.id, JSON.stringify(c))
  })
  db.prepare(
    "UPDATE competitions SET error=NULL WHERE error IS NOT NULL AND json_extract(data,'$.source')='portal'",
  ).run()
  return db
}
export function tx(db, fn) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = fn()
    db.exec('COMMIT')
    return result
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}
export function scopes(m) {
  return [
    ['game', m.id],
    ['competition', m.competition],
    ['team', m.home.id],
    ['team', m.away.id],
  ]
}
export function eligible(db, token, m, kind, now) {
  const choices = db
    .prepare(
      `SELECT s.scope,s.events FROM subscriptions s JOIN sessions a ON a.user=s.user JOIN devices d ON d.session=a.hash
    WHERE d.token=? AND a.expires>? AND ((s.scope='game' AND s.target=?) OR (s.scope='team' AND s.target IN (?,?)) OR (s.scope='competition' AND s.target=?))`,
    )
    .all(token, now, m.id, m.home.id, m.away.id, m.competition)
  for (const scope of ['game', 'team', 'competition']) {
    const level = choices.filter((s) => s.scope === scope)
    if (level.length)
      return level.some((s) => JSON.parse(s.events).includes(kind))
  }
  return false
}
function enqueue(db, m, kind, key, now) {
  const recipients = new Set()
  const query = db.prepare(
    `SELECT d.token FROM subscriptions s JOIN sessions a ON a.user=s.user JOIN devices d ON d.session=a.hash WHERE s.scope=? AND s.target=? AND a.expires>? AND EXISTS(SELECT 1 FROM json_each(s.events) WHERE value=?)`,
  )
  for (const [scope, target] of scopes(m))
    for (const r of query.all(scope, target, now, kind)) recipients.add(r.token)
  const body =
    m.home.name +
    ' – ' +
    m.away.name +
    (m.score ? ' · ' + m.score.join(':') : '')
  for (const token of recipients)
    if (eligible(db, token, m, kind, now))
      db.prepare(
        'INSERT OR IGNORE INTO deliveries(token,eventKey,game,kind,title,body,due,created) VALUES(?,?,?,?,?,?,?,?)',
      ).run(token, key, m.id, kind, labels[kind], body, now, now)
}
export function transitions(old, m) {
  if (!old) return []
  const changes = []
  if (old.status === 'final' && m.status !== 'final') changes.push('correction')
  if (
    old.kickoff !== m.kickoff ||
    old.matchDay !== m.matchDay ||
    (old.status !== m.status &&
      ['cancelled', 'postponed'].some((s) =>
        [old.status, m.status].includes(s),
      ))
  )
    changes.push('rescheduled')
  if (
    !['live', 'halftime', 'final'].includes(old.status) &&
    ['live', 'halftime'].includes(m.status)
  )
    changes.push('start')
  if (old.status !== m.status && m.status === 'halftime')
    changes.push('halftime')
  if (old.status !== m.status && m.status === 'final') changes.push('end')
  if (m.score && JSON.stringify(old.score) !== JSON.stringify(m.score)) {
    const prev = old.score || [0, 0]
    if (old.status === 'final' || m.score.some((v, i) => v < prev[i]))
      changes.push('correction')
    else if (m.status !== 'final' && m.score.some((v, i) => v > prev[i]))
      changes.push('goal')
  }
  return changes
}
export function saveGame(db, m, now = Date.now(), fromReport = false) {
  const previous = db
    .prepare('SELECT data,revision,detailAt FROM games WHERE id=?')
    .get(m.id)
  const old = previous && JSON.parse(previous.data)
  if (
    old &&
    !fromReport &&
    m.status === 'scheduled' &&
    (['live', 'halftime'].includes(old.status) || old.endedInReport) &&
    m.kickoff === old.kickoff
  ) {
    m = {
      ...m,
      status: old.status,
      score: old.score,
      clock: old.clock,
      liveAvailable: old.liveAvailable,
      endedInReport: old.endedInReport,
    }
  }
  if (fromReport && m.status === 'final' && old?.status !== 'final')
    m.endedInReport = true
  const changes = transitions(old, m)
  const revision = (previous?.revision || 0) + (changes.length ? 1 : 0)
  db.prepare(
    `INSERT INTO games(id,competition,kickoff,status,data,revision) VALUES(?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET kickoff=excluded.kickoff,status=excluded.status,data=excluded.data,revision=excluded.revision,visible=1`,
  ).run(m.id, m.competition, m.kickoff, m.status, JSON.stringify(m), revision)
  for (const kind of changes)
    enqueue(db, m, kind, m.id + '/' + revision + '/' + kind, now)
}
export function scheduleAlerts(db, now = Date.now()) {
  const games = db
    .prepare(
      "SELECT data FROM games WHERE visible=1 AND status='scheduled' AND kickoff>? AND kickoff<=?",
    )
    .all(new Date(now).toISOString(), new Date(now + 15 * 60000).toISOString())
  tx(db, () => {
    for (const r of games) {
      const m = JSON.parse(r.data)
      if (
        db
          .prepare('INSERT OR IGNORE INTO reminders VALUES(?,?)')
          .run(m.id, m.kickoff).changes
      )
        enqueue(db, m, 'upcoming', m.id + '/reminder/' + m.kickoff, now)
    }
  })
}
export function profile(db, user) {
  const account = db
    .prepare('SELECT email,theme FROM users WHERE id=?')
    .get(user)
  return {
    ...account,
    favorites: db
      .prepare(
        'SELECT scope,target,label FROM favorites WHERE user=? ORDER BY label',
      )
      .all(user),
    subscriptions: db
      .prepare('SELECT scope,target,events FROM subscriptions WHERE user=?')
      .all(user)
      .map((s) => ({ ...s, events: JSON.parse(s.events) })),
  }
}
