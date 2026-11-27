import { adapters, catalog } from './sources/index.mjs'
import { saveGame, tx } from './db.mjs'
const minute = 60000
const current = catalog
  .filter((c) => c.source === 'driv')
  .map((c) => c.season)
  .sort()
  .at(-1)
const competitionMap = new Map(catalog.map((c) => [c.id, c]))
const hot = (m) =>
  m.kickoff &&
  !['final', 'postponed', 'cancelled'].includes(m.status) &&
  Math.abs(Date.now() - Date.parse(m.kickoff)) < 3 * 60 * minute
export async function syncCompetition(db, c, adapter = adapters[c.source]) {
  const now = Date.now()
  try {
    const matches = await adapter.schedule(c)
    const active = matches.some(hot)
    tx(db, () => {
      const oldCount = db
        .prepare(
          'SELECT count(*) n FROM games WHERE competition=? AND visible=1',
        )
        .get(c.id).n
      if (oldCount && !matches.length)
        throw Error('Unerwartet leerer Spielplan')
      db.prepare('UPDATE games SET visible=0 WHERE competition=?').run(c.id)
      for (const m of matches) {
        saveGame(db, m, now)
        if (adapter.detail && m.ticker && hot(m))
          db.prepare(
            'UPDATE games SET detailDue=COALESCE(detailDue,?) WHERE id=?',
          ).run(now, m.id)
      }
      const interval = active
        ? minute
        : c.source === 'euro' ||
            c.source === 'wse' ||
            (c.source === 'driv' && c.season !== current)
          ? 86400000
          : 10 * minute
      db.prepare(
        'UPDATE competitions SET updated=?,error=NULL,due=? WHERE id=?',
      ).run(now, now + interval, c.id)
    })
  } catch (e) {
    db.prepare('UPDATE competitions SET error=?,due=? WHERE id=?').run(
      now,
      now + 2 * minute,
      c.id,
    )
    console.warn(c.id, e.message)
    return false
  }
  const next = db
    .prepare('SELECT statsDue FROM competitions WHERE id=?')
    .get(c.id).statsDue
  if (next <= now) {
    let retry = false
    for (const field of ['rankings', 'scorers']) {
      if (!adapter[field]) continue
      try {
        const rows = await adapter[field](c)
        db.prepare('UPDATE competitions SET ' + field + '=? WHERE id=?').run(
          JSON.stringify(rows),
          c.id,
        )
        db.prepare(
          'DELETE FROM import_errors WHERE competition=? AND part=?',
        ).run(c.id, field)
      } catch (e) {
        retry = true
        db.prepare('INSERT OR IGNORE INTO import_errors VALUES(?,?)').run(
          c.id,
          field,
        )
        console.warn(c.id, field, e.message)
      }
    }
    db.prepare('UPDATE competitions SET statsDue=? WHERE id=?').run(
      now + (retry ? 5 : 60) * minute,
      c.id,
    )
  }
  return true
}
export async function syncDetail(db, id) {
  const row = db
    .prepare('SELECT data FROM games WHERE id=? AND visible=1')
    .get(id)
  if (!row) return
  const m = JSON.parse(row.data),
    c = competitionMap.get(m.competition)
  try {
    const r = await adapters[c.source].detail(c, m)
    tx(db, () => {
      const latest = JSON.parse(
        db.prepare('SELECT data FROM games WHERE id=?').get(id).data,
      )
      const { detail, ...facts } = r
      if (latest.status === 'final' && facts.status !== 'final') {
        db.prepare('UPDATE games SET detailDue=NULL WHERE id=?').run(id)
        return
      }
      if (latest.status === 'final' && latest.score) facts.score = latest.score
      saveGame(db, { ...latest, ...facts }, Date.now(), true)
      db.prepare(
        'UPDATE games SET detail=?,detailAt=?,detailDue=? WHERE id=?',
      ).run(
        JSON.stringify(detail),
        Date.now(),
        hot({ ...m, ...facts }) ? Date.now() + 20000 : null,
        id,
      )
    })
  } catch (e) {
    db.prepare('UPDATE games SET detailDue=? WHERE id=?').run(
      hot(m) ? Date.now() + 60000 : null,
      id,
    )
    console.warn(id, e.message)
  }
}
export async function tick(db) {
  const now = Date.now()
  const details = db
    .prepare(
      'SELECT id FROM games WHERE visible=1 AND detailDue<=? ORDER BY detailDue LIMIT 8',
    )
    .all(now)
  const due = db
    .prepare(
      `SELECT data FROM competitions WHERE due<=? AND json_extract(data,'$.source')!='portal'
    ORDER BY CASE WHEN due>0 THEN 0 ELSE 1 END, due, json_extract(data,'$.season') DESC, rowid LIMIT 3`,
    )
    .all(now)
  await Promise.all([
    ...details.map((m) => syncDetail(db, m.id)),
    ...due.map((r) => syncCompetition(db, JSON.parse(r.data))),
  ])
}
