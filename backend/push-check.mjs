import { DatabaseSync } from 'node:sqlite'
import { createHash, randomUUID } from 'node:crypto'
import { sendPush } from './push.mjs'

// Operator-only command. Never print device tokens or send to multiple devices.
async function main() {
  const [email, platform, device] = process.argv.slice(2)
  if (!email || !['android', 'ios'].includes(platform))
    throw Error('Aufruf: push-check.mjs TESTKONTO ios|android [Gerätekennung]')
  const db = new DatabaseSync(process.env.DATABASE_PATH, { readOnly: true })
  let devices, game
  try {
    devices = db
      .prepare(
        `SELECT d.token FROM devices d JOIN sessions s ON d.session=s.hash JOIN users u ON u.id=s.user
      WHERE u.email=? AND s.expires>? AND d.platform=?`,
      )
      .all(email.trim().toLowerCase(), Date.now(), platform)
    game = db
      .prepare(
        'SELECT id FROM games WHERE visible=1 ORDER BY kickoff DESC LIMIT 1',
      )
      .get()?.id
  } finally {
    db.close()
  }
  const options = devices.map((d) => ({
    ...d,
    id: createHash('sha256').update(d.token).digest('hex').slice(0, 12),
  }))
  if (!options.length)
    throw Error(
      'Kein aktives Gerät dieses Kontos für die Plattform registriert.',
    )
  if (!device) {
    console.log('Gerätekennungen: ' + options.map((d) => d.id).join(', '))
    return
  }
  const target = options.find((d) => d.id === device)
  if (!target) throw Error('Gerätekennung gehört nicht zu dieser Auswahl.')
  const id = randomUUID(),
    body = 'Gerätetest ' + id.slice(0, 8)
  const result = await sendPush({
    platform,
    token: target.token,
    eventKey: id,
    game,
    title: 'OKHockey · Push-Test',
    body,
  })
  if (result === 'simulated') return console.log('Lokaler Test protokolliert. PUSH_MODE=simulate.')
  if (result !== 'sent') throw Error('Der Provider hat das Gerät abgelehnt.')
  console.log(
    new Date().toISOString() +
      ' · Vom Provider angenommen. Auf dem Gerät prüfen: ' +
      body,
  )
}
main().catch((e) => {
  console.error(e.message)
  process.exitCode = 1
})
