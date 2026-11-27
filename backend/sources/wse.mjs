import { load } from 'cheerio'
import { DateTime } from 'luxon'
import { fetchText } from './index.mjs'
import '../settings.mjs'
const url = process.env.WSE_URL + '/the-complete-schedule-of-the-wse-rink-hockey-european-cups/'
export const cups = [
  ['champions', 'WSE Champions League Men'],
  ['champions-women', 'WSE Champions League Women'],
  ['cup', 'WSE Cup Men'],
  ['cup-women', 'WSE Cup Women'],
  ['trophy', 'WSE Trophy'],
].map(([id, name]) => ({
  id,
  name,
  series: id,
  region: 'Europa',
  source: 'wse',
  season: '2026/27',
  url,
  note: 'Offizieller Saisonspielplan. Die WSE veröffentlicht hier Paarungen und Spieltage. Anstoßzeiten und Live-Ergebnisse sind in dieser Quelle nicht enthalten.',
}))
let cached,
  expires = 0
export function calendar(html, c) {
  const $ = load(html),
    rows = []
  $('br').replaceWith('\n')
  let date = null,
    section = ''
  const paragraphs = $('p').filter((_, p) => /Match #\d+/.test($(p).text()))
  for (const p of paragraphs) {
    for (const raw of $(p).text().split('\n')) {
      const line = raw.replace(/\s+/g, ' ').trim()
      if (line.startsWith('WSE ')) {
        section = cups.find((cup) => line.startsWith(cup.name))?.name || ''
        const match = line.match(
          /(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) (\d{1,2} [A-Za-z]+ 20\d{2})$/,
        )
        date = match
          ? DateTime.fromFormat(
              match[1].replace('Febuary', 'February'),
              'd LLLL yyyy',
              { locale: 'en', zone: 'UTC' },
            ).toISODate()
          : null
        continue
      }
      if (section !== c.name || !date) continue
      const match = line.match(/^Match #(\d+)\s*[–-]\s*(.+)$/)
      if (!match) continue
      const pair = match[2]
        .split(/\s+[–-]\s+/)
        .at(-1)
        .split(/\s+x\s+/)
      if (pair.length !== 2 || !pair.every((t) => /\([A-Z]{3}\)\s*$/.test(t)))
        continue
      const team = (text) => ({ id: 'wse-' + text.trim(), name: text.trim() })
      rows.push({
        id: c.id + '-26-' + match[1],
        competition: c.id,
        number: match[1],
        kickoff: null,
        matchDay: date,
        home: team(pair[0]),
        away: team(pair[1]),
        status: 'scheduled',
        score: null,
        ticker: false,
        url,
      })
    }
  }
  if (!rows.length) throw Error('WSE-Paarungen fehlen')
  return rows
}
export const wse = {
  async schedule(c) {
    if (!cached || Date.now() > expires) {
      expires = Date.now() + 3600000
      cached = fetchText(url).catch((e) => {
        cached = null
        throw e
      })
    }
    return calendar(await cached, c)
  },
}
