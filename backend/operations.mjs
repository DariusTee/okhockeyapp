import { createHash, timingSafeEqual } from 'node:crypto'
import { isIP } from 'node:net'

export const workerMaxAge = 180_000
const minute = 60_000
const hash = (value) => createHash('sha256').update(value).digest()
function equal(a, b) {
  return timingSafeEqual(hash(a), hash(b))
}

export function clientAddress(req, proxyKey) {
  const peer = req.socket.remoteAddress || 'unknown'
  const ip = req.headers['x-okhockey-client']
  if (
    proxyKey &&
    ['127.0.0.1', '::ffff:127.0.0.1', '::1'].includes(peer) &&
    typeof ip === 'string' &&
    isIP(ip) &&
    equal(req.headers['x-okhockey-proxy'] || '', proxyKey)
  )
    return ip
  return peer
}

export function adminAllowed(header, passwordHash) {
  if (
    !/^[a-f0-9]{64}$/.test(passwordHash || '') ||
    !header?.startsWith('Basic ')
  )
    return false
  const pair = Buffer.from(header.slice(6), 'base64').toString()
  return (
    pair.startsWith('admin:') &&
    timingSafeEqual(hash(pair.slice(6)), Buffer.from(passwordHash, 'hex'))
  )
}

// Fixed-minute quotas. The global ceiling also bounds the number of IP entries.
export function traffic(perClient = 120, total = 1800) {
  if (![perClient, total].every((v) => Number.isSafeInteger(v) && v > 0))
    throw Error('Ungültiges API-Limit')
  const buckets = new Map(),
    clients = new Map()
  let period = -1,
    accepted = 0
  function bucket(now) {
    const key = Math.floor(now / minute)
    if (key !== period) {
      period = key
      accepted = 0
      clients.clear()
      for (const old of buckets.keys()) if (old <= key - 60) buckets.delete(old)
    }
    if (!buckets.has(key))
      buckets.set(key, { requests: 0, limited: 0, errors: 0 })
    return buckets.get(key)
  }
  return {
    allow(ip, now = Date.now()) {
      const stats = bucket(now)
      stats.requests++
      const n = clients.get(ip) || 0
      if (accepted >= total || n >= perClient) return false
      clients.set(ip, n + 1)
      accepted++
      return true
    },
    finish(status, now = Date.now()) {
      const b = bucket(now)
      if (status === 429) b.limited++
      if (status >= 500) b.errors++
    },
    summary(now = Date.now()) {
      bucket(now)
      const sums = { requests: 0, limited: 0, errors: 0 }
      for (const b of buckets.values())
        for (const key of Object.keys(sums)) sums[key] += b[key]
      return { ...sums, perClient, total }
    },
  }
}

export function workerState(db, now = Date.now()) {
  const row = db
    .prepare("SELECT updated,data FROM operations WHERE name='worker'")
    .get()
  return {
    ok: Boolean(row && row.updated > now - workerMaxAge && row.updated <= now),
    updated: row?.updated || null,
    upstreams: row ? JSON.parse(row.data) : {},
  }
}
export function sourceOverview(db, meter) {
  const rows = db
    .prepare(
      `SELECT c.id, c.data, c.updated, c.error, c.due,
    (SELECT count(*) FROM games g WHERE g.competition=c.id AND visible=1) AS games,
    (SELECT group_concat(part, ', ') FROM import_errors e WHERE e.competition=c.id) AS failed
    FROM competitions c ORDER BY c.error IS NULL, failed IS NULL,c.id`,
    )
    .all()
  return {
    at: Date.now(),
    worker: workerState(db),
    api: meter.summary(),
    sources: rows.map((r) => {
      const { name, season, source, region } = JSON.parse(r.data)
      const status =
        source === 'portal'
          ? 'Verbandslink'
          : r.error
            ? 'Importfehler'
            : r.failed
              ? 'Teilimport fehlgeschlagen'
              : !r.updated
                ? 'Erstimport ausstehend'
                : r.due < Date.now() - 300000
                  ? 'Überfällig'
                  : 'Aktuell'
      return {
        id: r.id,
        name,
        season,
        source,
        region,
        status,
        games: r.games,
        updated: r.updated,
        error: r.error,
        failed: r.failed,
        due: r.due,
      }
    }),
  }
}
const esc = (s) =>
  String(s ?? '–').replace(
    /[&<>"']/g,
    (ch) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        ch
      ],
  )
const when = (t) =>
  t ? new Date(t).toISOString().slice(0, 19).replace('T', ' ') : '–'
export function adminPage(s) {
  const table = (heads, rows) =>
    '<div><table><thead><tr>' +
    heads.map((x) => '<th>' + esc(x) + '</th>').join('') +
    '</tr></thead><tbody>' +
    rows
      .map(
        (r) =>
          '<tr>' + r.map((x) => '<td>' + esc(x) + '</td>').join('') + '</tr>',
      )
      .join('') +
    '</tbody></table></div>'
  return `<!doctype html><html lang="de"><meta charset="utf-8"><meta http-equiv="refresh" content="60"><meta name="viewport" content="width=device-width,initial-scale=1"><title>OKHockey · Betriebsübersicht</title>
<style>:root{color-scheme:light dark}body{font:16px/1.5 system-ui;max-width:85rem;margin:auto;padding:1.4rem}h1,h2{line-height:1.2}div{overflow:auto}table{width:100%;border-collapse:collapse}td,th{text-align:left;padding:.45rem .65rem;border-bottom:1px solid #8886}th{white-space:nowrap}a{color:inherit}</style>
<h1>OKHockey · Betriebsübersicht</h1><p>Stand ${when(s.at)} UTC · Aktualisierung jede Minute</p>
<h2>API und Worker</h2><p>Letzter abgeschlossener Worker-Durchlauf: ${when(s.worker.updated)} UTC · ${s.worker.ok ? 'Betriebsbereit' : 'Kein aktuelles Lebenszeichen'}</p>
<p>Letzte 60 Minuten seit API-Start: ${s.api.requests} Anfragen, ${s.api.limited} begrenzt, ${s.api.errors} Serverfehler. Minutenlimits: ${s.api.perClient} pro IP, ${s.api.total} insgesamt.</p>
<h2>Verbandsabrufe seit Worker-Start</h2>${table(
    ['Host', 'HTTP-Abrufe', 'Fehler', 'Zurückgestellt', 'Gesperrt bis (UTC)'],
    Object.entries(s.worker.upstreams).map(([host, v]) => [
      host,
      v.requests,
      v.errors,
      v.deferred,
      when(v.blockedUntil),
    ]),
  )}
<h2>Wettbewerbe</h2>${table(
    [
      'Wettbewerb',
      'Saison',
      'Quelle',
      'Status',
      'Spiele',
      'Letzter Import (UTC)',
      'Letzter Fehler (UTC)',
      'Nächster Abruf (UTC)',
    ],
    s.sources.map((c) => [
      c.name,
      c.season,
      c.source,
      c.failed ? c.status + ' · ' + c.failed : c.status,
      c.games,
      when(c.updated),
      when(c.error),
      when(c.due),
    ]),
  )}
<p><a href="/admin/status">Status als JSON</a></p></html>`
}
