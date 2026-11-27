import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openDb, saveGame, tx, types, scheduleAlerts } from '../db.mjs'
import { appServer, sports } from '../server.mjs'
import { deliver } from '../push.mjs'
import { syncCompetition } from '../sync.mjs'
import { fixtures, readXml, report } from '../sources/driv.mjs'
import { calendar, cups } from '../sources/wse.mjs'
import { catalog } from '../sources/index.mjs'
const c = catalog.find((c) => c.id === 'driv-30-643')
const sample = {
  id: 'test-game',
  number: 'test',
  competition: c.id,
  home: { id: 'test-home', name: 'Test Heim' },
  away: { id: 'test-away', name: 'Test Gast' },
  kickoff: '2026-03-29T22:30:00.000Z',
  status: 'scheduled',
  score: null,
  ticker: true,
}
async function setup(t) {
  const db = openDb(':memory:')
  let mail
  const server = appServer(db, {
    mailer: async (email, code) => {
      mail = { email, code }
    },
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve))
    db.close()
  })
  const request = async (path, method = 'GET', body, token) => {
    const response = await fetch(
      'http://127.0.0.1:' + server.address().port + '/v1' + path,
      {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: 'Bearer ' + token } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      },
    )
    return [response.status, await response.json()]
  }
  return { db, request, mail: () => mail }
}
test('Ligaauswahl bei Registrierung wird als Favorit gespeichert und geprüft', async (t) => {
  const { db, request } = await setup(t)
  const body = { email: 'ligen@example.invalid', password: 'test-password-01', leagues: [c.id, 'fpp-493', c.id] }
  assert.equal((await request('/auth/register', 'POST', { ...body, leagues: ['unbekannt'] }))[0], 400)
  assert.equal(db.prepare('SELECT count(*) AS n FROM users').get().n, 0)
  const [status, account] = await request('/auth/register', 'POST', body)
  assert.equal(status, 200)
  assert.deepEqual(account.favorites.map((f) => f.target).sort(), [c.id, 'fpp-493'].sort())
})
test('Konten, zweite Sitzung, Passwortreset und kaskadierende Löschung über HTTP', async (t) => {
  const { db, request, mail } = await setup(t),
    credentials = {
      email: 'hockey@example.invalid',
      password: 'test-password-01',
    }
  assert.equal((await request('/competitions'))[0], 200)
  assert.equal((await request('/me'))[0], 401)
  const [code, a] = await request('/auth/register', 'POST', credentials)
  assert.equal(code, 200)
  assert.notEqual(
    db.prepare('SELECT password FROM users').get().password,
    credentials.password,
  )
  assert.equal((await request('/auth/register', 'POST', credentials))[0], 409)
  const [, b] = await request('/auth/login', 'POST', credentials)
  assert.equal(
    (
      await request(
        '/me/favorite',
        'PUT',
        { scope: 'competition', target: c.id, label: c.name },
        a.token,
      )
    )[0],
    200,
  )
  await request('/me/theme', 'PUT', { theme: 'dark' }, a.token)
  const [, profile] = await request('/me', 'GET', null, b.token)
  assert.equal(profile.favorites[0].target, c.id)
  assert.equal(profile.theme, 'dark')
  await request('/logout', 'POST', {}, b.token)
  assert.equal((await request('/me', 'GET', null, b.token))[0], 401)
  await request('/auth/forgot', 'POST', { email: credentials.email })
  assert.equal(mail().email, credentials.email)
  const reset = {
    ...credentials,
    password: 'test-password-02',
    code: mail().code,
  }
  assert.equal((await request('/auth/reset', 'POST', reset))[0], 200)
  assert.equal((await request('/auth/reset', 'POST', reset))[0], 400)
  assert.equal((await request('/auth/login', 'POST', credentials))[0], 401)
  assert.equal((await request('/me', 'GET', null, a.token))[0], 401)
  const [, fresh] = await request('/auth/login', 'POST', reset)
  await request(
    '/me/device',
    'PUT',
    { token: 'test-device-token-123', platform: 'android' },
    fresh.token,
  )
  assert.equal(
    (await request('/me', 'DELETE', { password: 'wrong' }, fresh.token))[0],
    403,
  )
  assert.equal((await request('/me', 'DELETE', reset, fresh.token))[0], 200)
  for (const table of [
    'users',
    'resets',
    'sessions',
    'devices',
    'favorites',
    'subscriptions',
    'deliveries',
  ])
    assert.equal(db.prepare('SELECT COUNT(*) n FROM ' + table).get().n, 0)
})
test('Push-Abonnements überlappen, Retries, Halbzeit, Korrekturen und Spielverlegungen', async (t) => {
  const { db, request } = await setup(t)
  const [, a] = await request('/auth/register', 'POST', {
    email: 'push@example.invalid',
    password: 'test-password-01',
  })
  const device = { token: 'test-device-token-123', platform: 'ios' }
  await request('/me/device', 'PUT', device, a.token)
  for (const [scope, target] of [
    ['game', sample.id],
    ['team', sample.home.id],
    ['competition', c.id],
  ])
    await request(
      '/me/subscription',
      'PUT',
      { scope, target, events: types },
      a.token,
    )
  const now = Date.now(),
    m = { ...sample, kickoff: new Date(now + 600000).toISOString() }
  const save = (diff) => {
    Object.assign(m, diff)
    tx(db, () => saveGame(db, m, now, true))
  }
  save({})
  scheduleAlerts(db, now)
  scheduleAlerts(db, now)
  save({ kickoff: new Date(now + 660000).toISOString() })
  save({ status: 'live', score: [0, 0] })
  save({ score: [1, 0] })
  save({ score: [1, 0] })
  save({ status: 'halftime' })
  save({ status: 'live' })
  save({ status: 'final' })
  save({ score: [0, 0] })
  assert.deepEqual(
    db
      .prepare('SELECT kind FROM deliveries ORDER BY id')
      .all()
      .map((d) => d.kind),
    [
      'upcoming',
      'rescheduled',
      'start',
      'goal',
      'halftime',
      'end',
      'correction',
    ],
  )
  await request('/me/device', 'PUT', device, a.token)
  let sent = 0
  await deliver(db, async () => {
    sent++
    return 'sent'
  })
  await deliver(db, async () => {
    sent++
    return 'sent'
  })
  assert.equal(sent, 6)
  save({ score: [2, 0] })
  await deliver(db, async () => {
    throw Error('Test-Unterbrechung')
  })
  assert.equal(db.prepare('SELECT max(attempts) a FROM deliveries').get().a, 1)
  for (const [scope, target] of [
    ['game', m.id],
    ['team', m.home.id],
    ['competition', c.id],
  ])
    await request('/me/subscription', 'DELETE', { scope, target }, a.token)
  db.prepare('UPDATE deliveries SET due=0 WHERE attempts=1').run()
  await deliver(db, async () => {
    assert.fail('Abbestellte Meldung')
  })
})
test('Fehler und leere Antworten behalten den letzten vollständigen Import', async (t) => {
  const { db, request } = await setup(t)
  const adapter = {
    schedule: async () => [sample],
    rankings: async () => [['1', 'Testteam', '1', '3:2', '3']],
  }
  assert.equal(await syncCompetition(db, c, adapter), true)
  await syncCompetition(db, c, adapter)
  assert.equal(
    await syncCompetition(db, c, { schedule: async () => [] }),
    false,
  )
  const [, data] = await request('/competitions/' + c.id)
  assert.equal(data.games.length, 1)
  assert.ok(data.error)
  assert.ok(data.updated)
  assert.equal(data.rankings.length, 1)
  const [bad] = await request('/games?date=2026-02-30')
  assert.equal(bad, 400)
  const [, games] = await request('/games?zone=Europe%2FBerlin&date=2026-03-30')
  assert.equal(games[0].id, sample.id)
  assert.equal(
    (await request('/games?zone=Europe%2FBerlin&date=2026-03-29'))[1].length,
    0,
  )
})
test('DRIV ignoriert die Ticker-Freischaltung als Startsignal und schützt vor ungültigem XML', () => {
  const feed = readXml(
    '<ihs><Spiel><spielnr>1</spielnr><heim>Heim</heim><gast>Gast</gast><datum>29.03.2026 15:00:00</datum><resultat>0:0</resultat><livetickeron>1</livetickeron></Spiel></ihs>',
  )
  const [m] = fixtures(feed, c)
  const midnight = fixtures({Spiel: {...feed.Spiel, datum: '29.03.2026 00:00:00'}}, c)[0]
  assert.equal(midnight.kickoff, null)
  assert.equal(midnight.matchDay, '2026-03-29')
  assert.equal(m.status, 'scheduled')
  assert.equal(m.score, null)
  assert.equal(m.kickoff, '2026-03-29T13:00:00.000Z')
  const r = {
    spielnr: '1',
    spielbeginn: '15:02',
    spieltoreheim: '1',
    spieltoregast: '0',
    messages: { message: { text: 'Pause', order: '4' } },
  }
  assert.equal(report({ liveticker: r }, m, true).status, 'halftime')
  assert.throws(() => readXml('<!DOCTYPE xml><ihs/>'))
  assert.throws(() => report({ liveticker: { spielnr: '2' } }, m, true))
})
test('WSE-Kalender hält offene Anstoßzeiten und Platzhalter aus dem Liveticker', () => {
  const c = cups[0]
  const html =
    '<p>' +
    c.name +
    ' – Matchday 1 – Thu 26 November 2026<br>Match #01 – Heim (GER) x Gast (POR)<br>Match #02 – Winner SF #1 x Winner SF #2</p>'
  const [m] = calendar(html, c)
  assert.equal(m.kickoff, null)
  assert.equal(m.matchDay, '2026-11-26')
  const db = openDb(':memory:')
  try {
    saveGame(db, m)
    assert.equal(
      sports(
        db,
        '/games',
        new URLSearchParams('date=2026-11-26&zone=Asia/Tokyo'),
      )[0].id,
      m.id,
    )
    assert.equal(calendar(html, c).length, 1)
  } finally {
    db.close()
  }
})
