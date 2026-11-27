import { load } from 'cheerio'
import { DateTime } from 'luxon'
import { fetchText } from './index.mjs'
const clean = (text) => text.replace(/\s+/g, ' ').trim()
import '../settings.mjs'
const base = process.env.FPP_URL
async function rankingPage(c) {
  const html = await fetchText(c.url.replace('/Competicao/', '/Classificacao/'))
  const $ = load(html)
  const rows = $('tr').filter((_, tr) => $(tr).find('td.clube a').length > 0)
  if (!rows.length) throw Error('FPP-Tabelle fehlt')
  return rows
    .map((_, tr) => {
      const cells = $(tr).children('td'),
        link = cells.eq(1).find('a'),
        logo = link.find('img').attr('src')
      return {
        id: link.attr('href'),
        name: clean(link.text()),
        logo: logo?.startsWith('https://plataforma.fpp.pt/') ? logo : null,
        clubId: logo?.match(/CLUBE_(\d+)/i)?.[1],
        standing: [
          cells.eq(0).text(),
          link.text(),
          cells.eq(3).text(),
          cells.eq(7).text() + ':' + cells.eq(8).text(),
          cells.eq(2).text(),
        ].map(clean),
      }
    })
    .get()
}
export const fpp = {
  async schedule(c) {
    const $ = load(await fetchText(c.url))
    const teams = new Map((await rankingPage(c)).map((t) => [t.id, t]))
    function team(link) {
      const path = link.attr('href'),
        t = teams.get(path)
      return {
        id: 'fpp-' + path?.split('/').pop(),
        name: clean(link.text()),
        logo: t?.logo,
        club: t?.clubId ? { id: 'pt-' + t.clubId, name: t.name } : null,
      }
    }
    const matches = $('tr')
      .filter((_, e) => $(e).find('.coluna-numero').length)
      .map((_, tr) => {
        const row = $(tr),
          number = clean(row.find('.coluna-numero').text()),
          date = clean(row.find('.coluna-data').eq(1).text()),
          links = row.find('.coluna-equipa a')
        if (links.length !== 2 || !number)
          throw Error('Unvollständiges FPP-Spiel')
        const scoreText = clean(row.find('.resultado').text())
        const score = /^\d+\s*-\s*\d+$/.test(scoreText)
          ? scoreText.split('-').map(Number)
          : null
        const page = row.find('a[href^="/jogo/"]').attr('href'),
          stream = row.find('a[href^="https://tv.fpp.pt/"]').attr('href')
        return {
          id: c.id + '-' + number,
          number,
          competition: c.id,
          kickoff: DateTime.fromFormat(date, 'yyyy-MM-dd HH:mm', {
            zone: 'Europe/Lisbon',
          })
            .toUTC()
            .toISO(),
          home: team(links.eq(0)),
          away: team(links.eq(1)),
          score,
          status: score ? 'final' : 'scheduled',
          ticker: false,
          stream,
          url: page ? base + page : c.url,
        }
      })
      .get()
    if (!matches.length) throw Error('FPP-Spielplan fehlt')
    return matches
  },
  async detail(c, m) {
    if (!m.url.startsWith(base + '/jogo/')) throw Error('Kein FPP-Spielbericht')
    const $ = load(await fetchText(m.url))
    const squads = $('#Equipas .team')
    const players = (i) =>
      squads
        .eq(i)
        .find('.players .player p')
        .map((_, el) => {
          const hit = clean($(el).text()).match(/^N.º\s*(\d+)\s*-\s*(.+)$/)
          return hit ? { number: hit[1], name: hit[2] } : null
        })
        .get()
    return {
      status: m.status,
      score: m.score,
      liveAvailable: false,
      detail: { home: players(0), away: players(1), messages: [], events: [] },
    }
  },
  async rankings(c) {
    return (await rankingPage(c)).map((t) => t.standing)
  },
}
