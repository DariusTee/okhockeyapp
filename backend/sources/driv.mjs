import { XMLParser, XMLValidator } from 'fast-xml-parser'
import { DateTime } from 'luxon'
import { fetchText } from './index.mjs'
const parser = new XMLParser({
  parseTagValue: false,
  ignoreAttributes: true,
  processEntities: false,
})
const list = (x) =>
  Array.isArray(x) ? x : x && typeof x === 'object' ? [x] : []
const str = (x) => (typeof x === 'string' ? x.trim() : '')
const clubs = [
  'RHC Recklinghausen',
  'SK Germania Herringen',
  'TuS-Düsseldorf Nord',
  'RESG Walsum',
  'IGR Remscheid',
  'RSC Cronenberg',
  'SGR Darmstadt',
  'RSC Gera',
  'SC Bison Calenberg',
  'Hülser SV Krefeld',
  'ERG Iserlohn',
]
function team(name, id, c) {
  name = str(name)
  const club = clubs.find(
    (club) => name === club || name.startsWith(club + ' '),
  )
  return {
    id: 'driv-' + (str(id) || c.id + '-' + name),
    name,
    club: club ? { id: 'de-' + club, name: club } : null,
  }
}
export function readXml(xml) {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml) || XMLValidator.validate(xml) !== true)
    throw Error('Ungültiges Liga-XML')
  const root = parser.parse(xml).ihs
  if (!root || typeof root !== 'object') throw Error('Unbekannter Liga-Feed')
  return root
}
import '../settings.mjs'
async function feed(name, c, number) {
  const url = new URL(
    name + '.aspx', process.env.DRIV_FEED_URL,
  )
  url.searchParams.set('saisonid', c.seasonId)
  if (number) url.searchParams.set('spielnr', number)
  else {
    url.searchParams.set('id', c.league)
    url.searchParams.set('typ', 'liga')
    if (name === 'spielplan') url.searchParams.set('list', 'all')
  }
  return readXml(await fetchText(url))
}
export function fixtures(root, c) {
  if (!root.xmlversion && !root.Spiel) throw Error('Spielplan fehlt')
  return list(root.Spiel).map((r) => {
    const number = str(r.spielnr)
    const localTime = DateTime.fromFormat(str(r.datum), 'dd.MM.yyyy HH:mm:ss', {
      zone: 'Europe/Berlin',
    })
    const timeUnconfirmed = str(r.datum).endsWith(' 00:00:00')
    const status =
      r.abgesagt === '1'
        ? 'cancelled'
        : r.gespielt === '1'
          ? 'final'
          : r.verschoben === '1'
            ? 'postponed'
            : 'scheduled'
    const score =
      status === 'final' && /^\d+\s*:\s*\d+$/.test(str(r.resultat))
        ? r.resultat.split(':').map(Number)
        : null
    if (!number || !str(r.heim) || !str(r.gast))
      throw Error('Unvollständige Spielkennung')
    return {
      id: c.id + '-' + number,
      number,
      competition: c.id,
      kickoff: timeUnconfirmed ? null : localTime.toUTC().toISO(),
      matchDay: timeUnconfirmed ? localTime.toISODate() : undefined,
      home: team(r.heim, r.heimid, c),
      away: team(r.gast, r.gastid, c),
      status,
      score,
      ticker: r.livetickeron === '1',
      venue: str(r.spielort),
      url: c.url,
    }
  })
}
function lineup(r) {
  return ['aufstellungTorhueter', 'aufstellungSpieler']
    .flatMap((key) =>
      list(r?.[key]?.spieler).map((p) => ({
        name: str(p.aufstellungSpieler),
        number: str(p.AufstellungNr || p.aufstellungNr),
      })),
    )
    .filter((p) => p.name)
}
export function report(root, m, ticker) {
  const r = root[ticker ? 'liveticker' : 'matchprotokoll']
  if (!r || str(r.spielnr) !== m.number)
    throw Error('Kein passender Spielbericht')
  const events = [
    ...list(r.tore?.tor).map((e) => ({
      time: str(e.torzeit),
      text: [
        'Tor',
        str(e.torspieler),
        e.torheim === '1' ? m.home.name : m.away.name,
      ]
        .filter(Boolean)
        .join(' · '),
    })),
    ...list(r.strafen?.strafe).map((e) => ({
      time: str(e.strafezeit),
      text: ['Strafe', str(e.strafencode), str(e.strafespieler)]
        .filter(Boolean)
        .join(' · '),
    })),
    ...list(r.events?.event).map((e) => ({
      time: str(e.eventzeit),
      text: str(e.eventname),
    })),
  ].sort((a, b) => a.time.localeCompare(b.time, undefined, { numeric: true }))
  const messages = list(r.messages?.message)
    .sort((a, b) => Number(a.order) - Number(b.order))
    .map((e) => ({ time: str(e.spielzeit), text: str(e.text) }))
    .filter((e) => e.text)
  const active = Boolean(str(r.spielbeginn))
  const ended = Boolean(str(r.spielende))
  const last = messages.at(-1)
  const status =
    ended || m.status === 'final'
      ? 'final'
      : active
        ? /^(pause|halbzeit)$/i.test(last?.text)
          ? 'halftime'
          : 'live'
        : m.status
  const score =
    (active || ended) &&
    [r.spieltoreheim, r.spieltoregast].every((s) => /^\d+$/.test(str(s)))
      ? [Number(r.spieltoreheim), Number(r.spieltoregast)]
      : m.score
  return {
    status,
    score,
    liveAvailable: ticker && active && !ended,
    clock: ticker ? messages.filter((x) => x.time).at(-1)?.time : null,
    detail: {
      home: lineup(r.aufstellungheim),
      away: lineup(r.aufstellunggast),
      events,
      messages,
    },
  }
}
const single = {
  async schedule(c) {
    return fixtures(await feed('spielplan', c), c)
  },
  async rankings(c) {
    const r = await feed('tabelle', c)
    if (!r.Mannschaften && !r.xmlversion) throw Error('Tabelle fehlt')
    return list(r.Mannschaften?.Mannschaft).map((t) => [
      t.Rang,
      str(t.Team),
      t.Spiele,
      t.Tore,
      t.Punkte,
    ])
  },
  async scorers(c) {
    const r = await feed('scorerliste', c)
    if (!r.xmlversion && !r.Spieler) throw Error('Torschützenliste fehlt')
    return list(r.Spieler).map((p) => [
      p.platz,
      [str(p.vorname), str(p.nachname)].filter(Boolean).join(' '),
      str(p.verein),
      p.totaltore,
    ])
  },
  async detail(c, m) {
    const ticker = m.ticker && m.status !== 'final'
    return report(
      await feed(ticker ? 'liveticker' : 'matchblatt', c, m.number),
      m,
      ticker,
    )
  },
}

export const driv = { detail: single.detail }
for (const method of ['schedule', 'rankings', 'scorers']) {
  driv[method] = async (c) => {
    const ids = c.league.split(',')
    if (ids.length === 1) return single[method](c)
    const parts = await Promise.all(
      ids.map((league) => single[method]({ ...c, league })),
    )
    return parts.flatMap((rows, i) =>
      method === 'schedule'
        ? rows
        : rows.map((row) => [row[0] + ' · ' + ids[i], ...row.slice(1)]),
    )
  }
}
