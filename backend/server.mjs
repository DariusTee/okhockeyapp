import { createServer } from 'node:http'
import { probeOrigin } from './settings.mjs'
import { existsSync, createReadStream, statSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { extname, resolve, sep } from 'node:path'
import { DateTime, IANAZone } from 'luxon'
import { openDb, profile } from './db.mjs'
import { account, identify, fail } from './auth.mjs'
import { adapters } from './sources/index.mjs'
import {
  traffic,
  clientAddress,
  adminAllowed,
  adminPage,
  sourceOverview,
  workerState,
} from './operations.mjs'
const dist = fileURLToPath(new URL('../mobile/dist/', import.meta.url))
const games = (db, where, params = [], order = 'kickoff', limit = 500) =>
  db
    .prepare(
      'SELECT data FROM games WHERE visible=1 AND (' +
        where +
        ') ORDER BY ' +
        order +
        ' LIMIT ?',
    )
    .all(...params, limit)
    .map((r) => JSON.parse(r.data))
const compact = (r) => ({
  ...JSON.parse(r.data),
  updated: r.updated,
  error: r.error,
})
function dayBounds(date, zone) {
  if (!IANAZone.isValidZone(zone) || !/^\d{4}-\d{2}-\d{2}$/.test(date))
    fail(400, 'Ungültiger Kalendertag.')
  const day = DateTime.fromISO(date, { zone })
  if (!day.isValid) fail(400, 'Ungültiger Kalendertag.')
  return [day.toUTC().toISO(), day.plus({ days: 1 }).toUTC().toISO()]
}
export function sports(db, path, q, auth) {
  const comps = db
    .prepare(
      "SELECT id,data,updated,error FROM competitions ORDER BY json_extract(data,'$.season') DESC,rowid",
    )
    .all()
  if (path === '/competitions') return comps.map(compact)
  if (path.startsWith('/competitions/')) {
    const r = db
      .prepare('SELECT * FROM competitions WHERE id=?')
      .get(path.slice(14))
    if (!r) fail(404, 'Wettbewerb nicht gefunden.')
    const c = compact(r)
    return {
      ...c,
      rankings: JSON.parse(r.rankings),
      scorers: JSON.parse(r.scorers),
      games: games(
        db,
        'competition=?',
        [c.id],
        "COALESCE(kickoff,json_extract(data,'$.matchDay'))",
        10000,
      ),
      history: comps
        .map(compact)
        .filter((x) => x.series === c.series && x.id !== c.id),
    }
  }
  if (path.startsWith('/games/')) {
    const row = db
      .prepare('SELECT * FROM games WHERE id=? AND visible=1')
      .get(path.slice(7))
    if (!row) fail(404, 'Spiel nicht gefunden.')
    const m = JSON.parse(row.data),
      c = compact(comps.find((r) => r.id === m.competition))
    if (
      adapters[c.source]?.detail &&
      (!row.detailAt ||
        Date.now() - row.detailAt > (m.status === 'final' ? 86400000 : 30000))
    )
      db.prepare(
        'UPDATE games SET detailDue=COALESCE(detailDue,?) WHERE id=?',
      ).run(Date.now(), m.id)
    return {
      ...m,
      competitionInfo: c,
      detail: JSON.parse(row.detail),
      detailAt: row.detailAt,
    }
  }
  if (path === '/games' || path === '/home') {
    const zone = q.get('zone') || 'Europe/Berlin',
      today = DateTime.now().setZone(zone).toISODate()
    const bounds = dayBounds(q.get('date') || today, zone)
    const localDay = q.get('date') || today
    const day = games(
      db,
      "(kickoff>=? AND kickoff<?) OR (kickoff IS NULL AND json_extract(data,'$.matchDay')=?)",
      [...bounds, localDay],
      'kickoff IS NULL,kickoff',
      10000,
    )
    if (path === '/games') return day
    const live = games(
      db,
      "status IN ('live','halftime') AND detailAt>=?",
      [Date.now() - 120000],
      'kickoff DESC',
      100,
    )
    let following = [],
      preferred = []
    if (auth) {
      const { favorites } = profile(db, auth.user)
      const ids = [
        ...new Set(
          favorites
            .filter((f) => f.scope === 'competition')
            .map((f) => f.target),
        ),
      ]
      preferred = comps.map(compact).filter((c) => ids.includes(c.id))
      const filter = `EXISTS(SELECT 1 FROM favorites f WHERE f.user=? AND (
        (f.scope='team' AND f.target IN(json_extract(games.data,'$.home.id'),json_extract(games.data,'$.away.id'))) OR
        (f.scope='club' AND f.target IN(json_extract(games.data,'$.home.club.id'),json_extract(games.data,'$.away.club.id'))) OR
        (f.scope='competition' AND f.target=competition)))`
      following = games(
        db,
        filter + " AND (kickoff>=? OR json_extract(data,'$.matchDay')>=?)",
        [auth.user, bounds[0], localDay],
        "COALESCE(kickoff,json_extract(data,'$.matchDay'))",
        12,
      )
    }
    return {
      live,
      today: day,
      upcoming: games(
        db,
        "status='scheduled' AND (kickoff>=? OR json_extract(data,'$.matchDay')>?)",
        [bounds[1], localDay],
        "COALESCE(kickoff,json_extract(data,'$.matchDay')||'T23:59')",
        8,
      ),
      recent: games(db, "status='final'", [], 'kickoff DESC', 8),
      following,
      competitions: preferred.length
        ? preferred
        : comps
            .map(compact)
            .filter((c) => c.updated)
            .slice(0, 5),
      updated: Math.max(0, ...comps.map((r) => r.updated || 0)),
      errors: comps.some((r) => r.error),
    }
  }
  return undefined
}
export function appServer(
  db,
  {
    mailer,
    meter = traffic(
      Number(process.env.API_REQUESTS_PER_MINUTE || 120),
      Number(process.env.API_GLOBAL_PER_MINUTE || 1800),
    ),
    adminHash = process.env.ADMIN_PASSWORD_SHA256,
    proxyKey = process.env.PROXY_TOKEN,
  } = {},
) {
  const origins = new Set([
    ...process.env.NATIVE_ORIGINS.split(',').filter(Boolean),
    ...(process.env.ALLOWED_ORIGINS || '').split(',').filter(Boolean),
  ])
  return createServer(async (req, res) => {
    const send = (s, value) => {
      res.writeHead(s, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      })
      res.end(JSON.stringify(value))
    }
    try {
      const url = new URL(req.url, probeOrigin())
      const admin = ['/admin', '/admin/', '/admin/status'].includes(
        url.pathname,
      )
      const ip = clientAddress(req, proxyKey)
      const origin = req.headers.origin
      if (!admin && origin && origins.has(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin)
        res.setHeader('Access-Control-Expose-Headers', 'Retry-After')
        res.setHeader('Vary', 'Origin')
      }
      if (admin || url.pathname.startsWith('/v1/')) {
        res.once('finish', () => meter.finish(res.statusCode))
        if (!meter.allow(ip)) {
          res.setHeader(
            'Retry-After',
            Math.ceil((60000 - (Date.now() % 60000)) / 1000),
          )
          return send(429, {
            error: 'Anfragelimit erreicht. Bitte später erneut versuchen.',
          })
        }
      }
      if (admin) {
        if (!adminHash) return send(404, { error: 'Nicht gefunden.' })
        if (!adminAllowed(req.headers.authorization, adminHash)) {
          res.setHeader(
            'WWW-Authenticate',
            'Basic realm="OKHockey Betrieb", charset="UTF-8"',
          )
          return send(401, { error: 'Admin-Anmeldung erforderlich.' })
        }
        if (req.method !== 'GET')
          return send(405, { error: 'Nur Lesezugriff.' })
        const status = sourceOverview(db, meter)
        if (url.pathname === '/admin/status') return send(200, status)
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          'Content-Security-Policy':
            "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
        })
        return res.end(adminPage(status))
      }
      if (req.method === 'OPTIONS') {
        res.writeHead(204, {
          'Access-Control-Allow-Headers': 'Authorization,Content-Type',
          'Access-Control-Allow-Methods': 'GET,PUT,POST,DELETE,OPTIONS',
        })
        return res.end()
      }
      if (url.pathname === '/health')
        return send(200, { ok: db.prepare('SELECT 1 n').get().n === 1 })
      if (url.pathname === '/ready') {
        const ok = workerState(db).ok
        return send(ok ? 200 : 503, { ok, api: true, worker: ok })
      }
      if (!url.pathname.startsWith('/v1/')) {
        const file = resolve(
          dist,
          '.' +
            decodeURIComponent(
              url.pathname === '/' ? '/index.html' : url.pathname,
            ),
        )
        if (
          !['GET', 'HEAD'].includes(req.method) ||
          !file.startsWith(resolve(dist) + sep) ||
          !existsSync(file) ||
          !statSync(file).isFile()
        )
          fail(404, 'Nicht gefunden.')
        res.setHeader(
          'Content-Type',
          {
            '.html': 'text/html; charset=utf-8',
            '.css': 'text/css',
            '.js': 'application/javascript',
            '.png': 'image/png',
            '.svg': 'image/svg+xml',
            '.jpg': 'image/jpeg',
            '.jpeg': 'image/jpeg',
            '.gif': 'image/gif',
            '.webp': 'image/webp',
            '.ico': 'image/x-icon',
            '.woff2': 'font/woff2',
          }[extname(file)] || 'application/octet-stream',
        )
        if (req.method === 'HEAD') return res.end()
        return createReadStream(file).pipe(res)
      }
      const auth = identify(db, req.headers.authorization),
        path = decodeURIComponent(url.pathname.slice(3))
      if (req.method === 'GET' && !path.startsWith('/me')) {
        const result = sports(db, path, url.searchParams, auth)
        if (result === undefined) fail(404, 'Nicht gefunden.')
        return send(200, result)
      }
      let size = 0,
        parts = []
      for await (const chunk of req) {
        size += chunk.length
        if (size > 16384) fail(413, 'Anfrage zu groß.')
        parts.push(chunk)
      }
      let body = {}
      if (parts.length) {
        try {
          body = JSON.parse(Buffer.concat(parts))
          if (!body || Array.isArray(body) || typeof body !== 'object')
            throw Error()
        } catch {
          fail(400, 'Ungültiges JSON.')
        }
      }
      send(
        200,
        await account(db, {
          path,
          method: req.method,
          body,
          auth,
          ip,
          mailer,
        }),
      )
    } catch (e) {
      if (!e.status) console.error('API', e.name)
      send(
        e.status || 500,
        e.status ? { error: e.message } : { error: 'Anfrage fehlgeschlagen.' },
      )
    }
  })
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const db = openDb(),
    server = appServer(db),
    port = Number(process.env.PORT || 4173)
  server.listen(port, process.env.HOST, () =>
    console.log('OKHockey API auf Port ' + port),
  )
  for (const sig of ['SIGTERM', 'SIGINT'])
    process.on(sig, () =>
      server.close(() => {
        db.close()
        process.exit()
      }),
    )
}
