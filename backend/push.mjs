import { connect } from 'node:http2'
import { sign, createHash } from 'node:crypto'
import { GoogleAuth } from 'google-auth-library'
import { eligible, tx } from './db.mjs'
const env = process.env
let google, apple
function appleToken() {
  if (apple && Date.now() - apple.at < 45 * 60000) return apple.jwt
  const enc = (x) => Buffer.from(JSON.stringify(x)).toString('base64url')
  const payload =
    enc({ alg: 'ES256', kid: env.APNS_KEY_ID }) +
    '.' +
    enc({ iss: env.APNS_TEAM_ID, iat: Math.floor(Date.now() / 1000) })
  const signature = sign('sha256', Buffer.from(payload), {
    key: env.APNS_PRIVATE_KEY.replace(/\\n/g, '\n'),
    dsaEncoding: 'ieee-p1363',
  })
  apple = {
    at: Date.now(),
    jwt: payload + '.' + signature.toString('base64url'),
  }
  return apple.jwt
}
async function fcmToken() {
  google ??= new GoogleAuth({
    credentials: env.FCM_SERVICE_ACCOUNT_JSON
      ? JSON.parse(env.FCM_SERVICE_ACCOUNT_JSON)
      : undefined,
    scopes: ['https://www.googleapis.com/auth/firebase.messaging'],
  })
  return google.getAccessToken()
}
export async function sendPush(
  d,
  { request = fetch, session = connect, tokenForGoogle = fcmToken } = {},
) {
  const mode = env.PUSH_MODE || (env.APP_ENV === 'development' ? 'simulate' : 'send')
  if (mode === 'simulate') {
    console.log('Push simuliert', d.platform, d.kind || 'Einzeltest')
    return 'simulated'
  }
  if (mode !== 'send') throw Error('Unbekannter PUSH_MODE')
  const collapse = createHash('sha256')
    .update(d.eventKey)
    .digest('hex')
    .slice(0, 48)
  if (d.platform === 'android') {
    if (!env.FCM_PROJECT_ID) throw Error('FCM nicht konfiguriert')
    const token = await tokenForGoogle()
    const r = await request(
      env.FCM_API_URL + '/projects/' +
        encodeURIComponent(env.FCM_PROJECT_ID) +
        '/messages:send',
      {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + token,
          'Content-Type': 'application/json',
        },
        signal: AbortSignal.timeout(10000),
        body: JSON.stringify({
          message: {
            token: d.token,
            notification: { title: d.title, body: d.body },
            data: { game: d.game, event: d.eventKey },
            android: {
              priority: 'HIGH',
              ttl: '900s',
              notification: { tag: collapse, channel_id: 'matches' },
            },
          },
        }),
      },
    )
    if (r.ok) return 'sent'
    const err = await r.json()
    if (err.error?.details?.some((e) => e.errorCode === 'UNREGISTERED'))
      return 'invalid'
    throw Error('FCM ' + r.status)
  }
  if (
    !env.APNS_PRIVATE_KEY ||
    !env.APNS_TOPIC ||
    !env.APNS_KEY_ID ||
    !env.APNS_TEAM_ID
  )
    throw Error('APNs nicht konfiguriert')
  const jwt = appleToken()
  const origin =
    env.APNS_SANDBOX === '1'
      ? env.APNS_SANDBOX_URL
      : env.APNS_API_URL
  return new Promise((resolve, reject) => {
    const client = session(origin)
    const timeout = setTimeout(() => {
      client.destroy()
      reject(Error('APNs Zeitüberschreitung'))
    }, 10000)
    const finish = (fn, v) => {
      clearTimeout(timeout)
      client.close()
      fn(v)
    }
    client.on('error', (e) => finish(reject, e))
    const req = client.request({
      ':method': 'POST',
      ':path': '/3/device/' + d.token,
      authorization: 'bearer ' + jwt,
      'apns-topic': env.APNS_TOPIC,
      'apns-push-type': 'alert',
      'apns-priority': '10',
      'apns-collapse-id': collapse,
      'apns-expiration': String(Math.floor(Date.now() / 1000) + 900),
    })
    let status,
      data = ''
    req.on('response', (h) => {
      status = h[':status']
    })
    req.on('data', (s) => {
      data += s
    })
    req.on('error', (e) => finish(reject, e))
    req.on('end', () => {
      if (status === 200) finish(resolve, 'sent')
      else if (status === 410 || data.includes('"BadDeviceToken"'))
        finish(resolve, 'invalid')
      else finish(reject, Error('APNs ' + status))
    })
    req.end(
      JSON.stringify({
        aps: { alert: { title: d.title, body: d.body }, sound: 'default' },
        game: d.game,
        event: d.eventKey,
      }),
    )
  })
}
export async function deliver(db, send = sendPush) {
  const now = Date.now()
  const rows = tx(db, () => {
    const due = db
      .prepare(
        'SELECT q.*,d.platform FROM deliveries q JOIN devices d ON d.token=q.token WHERE due<=? ORDER BY id LIMIT 6',
      )
      .all(now)
    for (const d of due)
      db.prepare('UPDATE deliveries SET due=? WHERE id=?').run(
        now + 120000,
        d.id,
      )
    return due
  })
  for (const d of rows) {
    const row = db
      .prepare('SELECT data FROM games WHERE id=? AND visible=1')
      .get(d.game)
    const game = row && JSON.parse(row.data)
    const obsolete =
      d.kind === 'upcoming' &&
      (game?.status !== 'scheduled' ||
        d.eventKey !== game?.id + '/reminder/' + game?.kickoff ||
        Date.parse(game?.kickoff) <= now)
    if (
      !game ||
      obsolete ||
      now - d.created > 900000 ||
      !eligible(db, d.token, game, d.kind, now)
    ) {
      db.prepare('UPDATE deliveries SET due=NULL WHERE id=?').run(d.id)
      continue
    }
    try {
      const result = await send(d)
      if (result === 'invalid')
        db.prepare('DELETE FROM devices WHERE token=?').run(d.token)
      else db.prepare('UPDATE deliveries SET due=NULL WHERE id=?').run(d.id)
    } catch (e) {
      console.warn('Push', d.platform, e.message)
      db.prepare(
        'UPDATE deliveries SET attempts=attempts+1,due=? WHERE id=?',
      ).run(Date.now() + Math.min(300000, 10000 * 2 ** d.attempts), d.id)
    }
  }
}
