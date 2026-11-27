import {
  createHash,
  randomBytes,
  randomUUID,
  scrypt,
  timingSafeEqual,
} from 'node:crypto'
import { promisify } from 'node:util'
import nodemailer from 'nodemailer'
import { profile, tx, types } from './db.mjs'
const derive = promisify(scrypt)
export const digest = (s) => createHash('sha256').update(s).digest('hex')
const secret = () => randomBytes(32).toString('base64url')
export function fail(status, message) {
  throw Object.assign(Error(message), { status })
}
function emailOf(s) {
  if (
    typeof s !== 'string' ||
    s.length > 254 ||
    !/^[-\w.+%]+@[\w.-]+\.[a-z]{2,}$/i.test(s.trim())
  )
    fail(400, 'Bitte eine gültige E-Mail-Adresse eingeben.')
  return s.trim().toLowerCase()
}
function passwordOf(s) {
  if (typeof s !== 'string' || s.length < 10 || s.length > 256)
    fail(400, 'Das Passwort muss 10 bis 256 Zeichen haben.')
  return s
}
async function hashPassword(p) {
  const salt = randomBytes(16).toString('hex')
  return salt + ':' + (await derive(p, salt, 64)).toString('hex')
}
async function verify(p, encoded) {
  if (typeof p !== 'string' || p.length > 256) return false
  const [salt, key] = (
    encoded || '00000000000000000000000000000000:' + '0'.repeat(128)
  ).split(':')
  return (
    timingSafeEqual(await derive(p, salt, 64), Buffer.from(key, 'hex')) &&
    Boolean(encoded)
  )
}
function limit(db, key, max, period) {
  const now = Date.now(),
    k = digest(key)
  const r = db
    .prepare(
      `INSERT INTO limits VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET
    count=CASE WHEN expires<=? THEN 1 ELSE count+1 END,expires=CASE WHEN expires<=? THEN excluded.expires ELSE expires END RETURNING count`,
    )
    .get(k, now + period, now, now)
  if (r.count > max)
    fail(429, 'Zu viele Versuche. Bitte später erneut versuchen.')
}
function session(db, user) {
  const token = secret()
  db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(
    digest(token),
    user,
    Date.now() + 30 * 86400000,
  )
  return { token, ...profile(db, user) }
}
export function identify(db, header) {
  if (!header) return null
  if (typeof header !== 'string' || !/^Bearer [\w-]{43}$/.test(header))
    fail(401, 'Bitte erneut anmelden.')
  const s = db
    .prepare('SELECT hash,user FROM sessions WHERE hash=? AND expires>?')
    .get(digest(header.slice(7)), Date.now())
  if (!s) fail(401, 'Die Sitzung ist abgelaufen.')
  return s
}
export async function sendReset(email, code) {
  if (!process.env.SMTP_URL || !process.env.MAIL_FROM)
    fail(503, 'Passwort-E-Mails sind noch nicht eingerichtet.')
  const mail = nodemailer.createTransport(process.env.SMTP_URL)
  await mail.sendMail({
    from: process.env.MAIL_FROM,
    to: email,
    subject: 'Dein OKHockey-Rücksetzcode',
    text:
      'Gib diesen Code innerhalb von 20 Minuten in OKHockey unter „Passwort zurücksetzen“ ein.\n\n' +
      code +
      '\n\nFalls du die E-Mail nicht angefordert hast, kannst du sie ignorieren.',
  })
}
export async function account(
  db,
  { path, method, body: b, auth, ip, mailer = sendReset },
) {
  if (path.startsWith('/auth/') && method === 'POST') {
    limit(db, 'ip/' + ip, 60, 15 * 60000)
    const email = emailOf(b.email)
    const user = db.prepare('SELECT * FROM users WHERE email=?').get(email)
    if (path === '/auth/register') {
      const selected = b.leagues === undefined ? [] : b.leagues
      if (!Array.isArray(selected) || selected.length > 100 || selected.some((id) => typeof id !== 'string' || id.length > 100))
        fail(400, 'Bitte gültige Ligen auswählen.')
      const unique = [...new Set(selected)]
      const leagues = unique.map((id) => db.prepare('SELECT json_extract(data, \'$.name\') AS name FROM competitions WHERE id=?').get(id))
      if (leagues.some((league) => !league)) fail(400, 'Eine ausgewählte Liga ist unbekannt.')
      const password = await hashPassword(passwordOf(b.password)),
        id = randomUUID()
      return tx(db, () => {
        if (
          !db
            .prepare(
              'INSERT OR IGNORE INTO users(id,email,password) VALUES(?,?,?)',
            )
            .run(id, email, password).changes
        )
          fail(409, 'Für diese Adresse ist keine Registrierung möglich.')
        const favorite = db.prepare("INSERT INTO favorites(user,scope,target,label) VALUES(?,'competition',?,?)")
        unique.forEach((leagueId, index) => favorite.run(id, leagueId, leagues[index].name))
        return session(db, id)
      })
    }
    if (path === '/auth/login') {
      limit(db, 'login/' + email, 20, 15 * 60000)
      if (!(await verify(b.password, user?.password)))
        fail(401, 'E-Mail oder Passwort ist falsch.')
      if (
        db.prepare('SELECT password FROM users WHERE id=?').get(user.id)
          ?.password !== user.password
      )
        fail(401, 'Bitte erneut anmelden.')
      return session(db, user.id)
    }
    if (path === '/auth/forgot') {
      limit(db, 'mail/' + email, 3, 30 * 60000)
      if (
        mailer === sendReset &&
        (!process.env.SMTP_URL || !process.env.MAIL_FROM)
      )
        fail(503, 'Passwort-E-Mails sind noch nicht eingerichtet.')
      if (user) {
        const code = randomBytes(12).toString('hex'),
          hash = digest(code)
        db.prepare('INSERT OR REPLACE INTO resets VALUES(?,?,?)').run(
          hash,
          user.id,
          Date.now() + 20 * 60000,
        )
        try {
          await mailer(email, code)
        } catch {
          db.prepare('DELETE FROM resets WHERE hash=?').run(hash)
          fail(503, 'Die E-Mail konnte nicht zugestellt werden.')
        }
      }
      return { ok: true }
    }
    if (path === '/auth/reset') {
      limit(db, 'reset/' + email, 12, 20 * 60000)
      const hash = digest(String(b.code).trim())
      const reset = db
        .prepare(
          'SELECT user FROM resets WHERE hash=? AND expires>? AND user=?',
        )
        .get(hash, Date.now(), user?.id || '')
      if (!reset) fail(400, 'Der Code ist ungültig oder abgelaufen.')
      const password = await hashPassword(passwordOf(b.password))
      return tx(db, () => {
        if (
          !db
            .prepare('DELETE FROM resets WHERE hash=? AND expires>?')
            .run(hash, Date.now()).changes
        )
          fail(400, 'Der Code ist abgelaufen.')
        db.prepare('UPDATE users SET password=? WHERE id=?').run(
          password,
          reset.user,
        )
        db.prepare('DELETE FROM sessions WHERE user=?').run(reset.user)
        return { ok: true }
      })
    }
  }
  if (!auth) fail(401, 'Bitte melde dich an.')
  if (path === '/me' && method === 'GET') return profile(db, auth.user)
  if (path === '/me' && method === 'DELETE') {
    const user = db
      .prepare('SELECT password FROM users WHERE id=?')
      .get(auth.user)
    if (!(await verify(b.password, user.password)))
      fail(403, 'Das Passwort ist falsch.')
    db.prepare('DELETE FROM users WHERE id=? AND password=?').run(
      auth.user,
      user.password,
    )
    return { ok: true }
  }
  if (path === '/logout' && method === 'POST') {
    db.prepare('DELETE FROM sessions WHERE hash=?').run(auth.hash)
    return { ok: true }
  }
  if (path === '/me/theme' && method === 'PUT') {
    if (!['system', 'light', 'dark'].includes(b.theme))
      fail(400, 'Unbekanntes Erscheinungsbild.')
    db.prepare('UPDATE users SET theme=? WHERE id=?').run(b.theme, auth.user)
  } else if (path === '/me/device' && ['PUT', 'DELETE'].includes(method)) {
    if (method === 'DELETE') {
      db.prepare('DELETE FROM devices WHERE session=?').run(auth.hash)
      return { ok: true }
    }
    if (
      typeof b.token !== 'string' ||
      b.token.length < 16 ||
      b.token.length > 4096 ||
      !/^[-\w:.]+$/.test(b.token)
    )
      fail(400, 'Ungültiges Gerätetoken.')
    {
      if (!['ios', 'android'].includes(b.platform))
        fail(400, 'Unbekannte Plattform.')
      if (
        !db
          .prepare(
            'SELECT 1 FROM devices WHERE token=? AND session=? AND platform=?',
          )
          .get(b.token, auth.hash, b.platform)
      )
        tx(db, () => {
          db.prepare('DELETE FROM devices WHERE session=? OR token=?').run(
            auth.hash,
            b.token,
          )
          db.prepare('INSERT INTO devices VALUES(?,?,?)').run(
            b.token,
            b.platform,
            auth.hash,
          )
        })
    }
    return { ok: true }
  } else if (
    ['/me/favorite', '/me/subscription'].includes(path) &&
    ['PUT', 'DELETE'].includes(method)
  ) {
    const fav = path === '/me/favorite',
      table = fav ? 'favorites' : 'subscriptions'
    if (
      !(
        fav ? ['team', 'club', 'competition'] : ['team', 'competition', 'game']
      ).includes(b.scope) ||
      typeof b.target !== 'string' ||
      !b.target.length ||
      b.target.length > 250
    )
      fail(400, 'Ungültige Auswahl.')
    if (method === 'DELETE')
      db.prepare(
        'DELETE FROM ' + table + ' WHERE user=? AND scope=? AND target=?',
      ).run(auth.user, b.scope, b.target)
    else {
      if (
        fav &&
        (typeof b.label !== 'string' || !b.label.trim() || b.label.length > 200)
      )
        fail(400, 'Name fehlt.')
      if (
        !fav &&
        (!Array.isArray(b.events) ||
          b.events.length > types.length ||
          !b.events.every((e) => types.includes(e)))
      )
        fail(400, 'Unbekannte Ereignisse.')
      db.prepare('INSERT OR REPLACE INTO ' + table + ' VALUES(?,?,?,?)').run(
        auth.user,
        b.scope,
        b.target,
        fav ? b.label : JSON.stringify([...new Set(b.events)]),
      )
    }
  } else fail(404, 'Unbekannte Anfrage.')
  return profile(db, auth.user)
}
