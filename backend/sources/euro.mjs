import { load } from 'cheerio'
import { DateTime } from 'luxon'
import { fetchText } from './index.mjs'

import '../settings.mjs'
export const finals = [
  [
    'em',
    'Europameisterschaft Herren',
    'portugal-wins-the-56th-edition-of-the-wse-euro-men-in-paredes',
  ],
  [
    'em-women',
    'Europameisterschaft Damen',
    'spain-raises-the-ninth-european-title-in-the-wse-euro-women',
  ],
].map(([id, name, slug]) => ({
  id,
  name,
  source: 'euro',
  url: process.env.WSE_URL + '/' + slug + '/',
  series: id,
  region: 'Europa',
  season: '2025',
  group: 'Paredes · Finaltag',
  note: 'Der offizielle Finalbericht enthält die vier Platzierungsspiele.',
}))
export const euro = {
  async schedule(c) {
    const $ = load(await fetchText(c.url))
    $('br').replaceWith('\n')
    const lines = $('p')
      .map((_, el) => $(el).text())
      .get()
      .join('\n')
      .replaceAll('\u00a0', ' ')
      .split('\n')
    let date
    const rows = []
    for (const line of lines) {
      const heading = line.match(
        /Finals.*?(\d{1,2} September)\s*\(local time\)/i,
      )
      if (heading) date = heading[1] + ' ' + c.season
      const match = line
        .trim()
        .match(
          /^Match (\d+)\s*–.*?–\s*(\d\d)[h:](\d\d)\s*–\s*(.+?)\s+vs\s+(.+?)\s*=\s*(\d+)-(\d+)$/i,
        )
      if (!date || !match) continue
      const [, number, h, m, home, away, a, b] = match
      const team = (name) => ({
        id: c.id + '-' + name.trim(),
        name: name.trim(),
      })
      const kickoff = DateTime.fromFormat(
        date + ' ' + h + ':' + m,
        'd MMMM yyyy HH:mm',
        { locale: 'en', zone: 'Europe/Lisbon' },
      )
        .toUTC()
        .toISO()
      if (!kickoff) throw Error('Unbekannter EM-Spieltermin')
      rows.push({
        id: c.id + '-2025-' + number,
        competition: c.id,
        number,
        kickoff,
        home: team(home),
        away: team(away),
        score: [Number(a), Number(b)],
        status: 'final',
        ticker: false,
        url: c.url,
      })
    }
    if (rows.length !== 4) throw Error('Unvollständiger EM-Finalbericht')
    return rows
  },
}
