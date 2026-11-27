import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash, generateKeyPairSync } from 'node:crypto'
import { createServer as h2Server, connect } from 'node:http2'
import { once } from 'node:events'
import { openDb } from '../db.mjs'
import { appServer } from '../server.mjs'
import { traffic, clientAddress, workerState } from '../operations.mjs'
import { sourceClient } from '../upstream.mjs'
import { sendPush } from '../push.mjs'

test('Adminzugang, veralteter Heartbeat und API-Limit einschließlich Auth-Fehlern', async (t) => {
  const db = openDb(':memory:'),
    meter = traffic(3, 20),
    passwordHash = createHash('sha256').update('test-pass').digest('hex')
  const server = appServer(db, { meter, adminHash: passwordHash })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    await new Promise((r) => server.close(r))
    db.close()
  })
  const get = (path, headers) =>
    fetch('http://127.0.0.1:' + server.address().port + path, { headers })
  assert.equal((await get('/ready')).status, 503)
  db.prepare("INSERT INTO operations VALUES('worker',?,'{}')").run(Date.now())
  assert.equal((await get('/ready')).status, 200)
  assert.equal(workerState(db, Date.now() + 181000).ok, false)
  assert.equal((await get('/admin')).status, 401)
  const headers = {
    Authorization: 'Basic ' + Buffer.from('admin:test-pass').toString('base64'),
  }
  const status = await (await get('/admin/status', headers)).json()
  assert.ok(status.sources.some((c) => c.source === 'driv'))
  assert.ok(status.worker.ok)
  const html = await get('/admin', headers)
  assert.equal(html.status, 200)
  assert.match(await html.text(), /Betriebsübersicht/)
  const denied = await get('/v1/competitions')
  assert.equal(denied.status, 429)
  assert.ok(Number(denied.headers.get('retry-after')) > 0)
  assert.equal(meter.summary().limited, 1)
})
test('Proxy-Adresse nur über authentifizierten lokalen Proxy, getrennte Client- und Gesamtbudgets', () => {
  const req = {
    socket: { remoteAddress: '127.0.0.1' },
    headers: { 'x-okhockey-client': '192.0.2.7', 'x-okhockey-proxy': 'test' },
  }
  assert.equal(clientAddress(req, 'test'), '192.0.2.7')
  assert.equal(clientAddress(req, 'other'), '127.0.0.1')
  const m = traffic(1, 2)
  assert.ok(m.allow('a', 0))
  assert.ok(!m.allow('a', 0))
  assert.ok(m.allow('b', 0))
  assert.ok(!m.allow('c', 0))
  assert.ok(m.allow('a', 60000))
  assert.equal(m.summary(3660000).requests, 0)
})
test('Quellenbudget trennt Hosts und respektiert die Wartezeit des Verbands', async () => {
  let time = 60000,
    calls = 0
  const client = sourceClient({
    now: () => time,
    wait: async (n) => {
      time += n
    },
    perMinute: 60,
    request: async () => {
      calls++
      return calls === 2
        ? new Response('', { status: 429, headers: { 'Retry-After': '15' } })
        : new Response('Feed')
    },
  })
  assert.equal(await client.read('https://one.example.invalid/feed'), 'Feed')
  await assert.rejects(client.read('https://one.example.invalid/feed'), /429/)
  assert.equal(time, 61000)
  await assert.rejects(
    client.read('https://one.example.invalid/feed'),
    /Wartezeit/,
  )
  assert.equal(await client.read('https://two.example.invalid/feed'), 'Feed')
  time += 15000
  assert.equal(await client.read('https://one.example.invalid/feed'), 'Feed')
  assert.equal(client.stats()['one.example.invalid'].deferred, 1)
})
test('Provider-Transport erzeugt sichtbare FCM- und APNs-Nachrichten ohne laufenden Client', async (t) => {
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const config = {
    FCM_PROJECT_ID: 'okhockey-test',
    APNS_PRIVATE_KEY: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    APNS_TOPIC: 'de.okhockey.app',
    APNS_SANDBOX: '0',
    APNS_KEY_ID: 'TEST',
    APNS_TEAM_ID: 'TEAM',
  }
  const old = Object.fromEntries(
    Object.keys(config).map((k) => [k, process.env[k]]),
  )
  Object.assign(process.env, config)
  t.after(() => {
    for (const [k, v] of Object.entries(old)) {
      if (v === undefined) delete process.env[k]
      else process.env[k] = v
    }
  })
  const d = {
    token: 'test-device',
    game: 'test-game',
    eventKey: 'test-event',
    title: 'Tor',
    body: 'Test',
  }
  assert.equal(
    await sendPush(
      { ...d, platform: 'android' },
      {
        tokenForGoogle: async () => 'test',
        request: async (url, req) => {
          assert.match(url, /\/projects\/okhockey-test\/messages:send$/)
          const { message } = JSON.parse(req.body)
          assert.deepEqual(message.notification, { title: 'Tor', body: 'Test' })
          assert.equal(message.data.game, d.game)
          assert.equal(message.android.notification.channel_id, 'matches')
          assert.equal(message.android.priority, 'HIGH')
          return new Response('{}')
        },
      },
    ),
    'sent',
  )
  const server = h2Server()
  let received
  server.on('stream', (stream, headers) => {
    let body = ''
    stream.on('data', (chunk) => {
      body += chunk
    })
    stream.on('end', () => {
      received = { headers, body: JSON.parse(body) }
      stream.respond({ ':status': 200 })
      stream.end()
    })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise((r) => server.close(r)))
  const result = await sendPush(
    { ...d, platform: 'ios' },
    {
      session: (origin) => {
        assert.equal(origin, 'https://api.push.apple.com')
        return connect('http://127.0.0.1:' + server.address().port)
      },
    },
  )
  assert.equal(result, 'sent')
  assert.equal(received.headers['apns-topic'], config.APNS_TOPIC)
  assert.equal(received.headers['apns-push-type'], 'alert')
  assert.equal(received.headers['apns-priority'], '10')
  assert.deepEqual(received.body.aps.alert, { title: 'Tor', body: 'Test' })
  assert.equal(received.body.game, d.game)
})
