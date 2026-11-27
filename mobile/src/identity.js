import clubLogos from './club-logos.json'
import deFlag from './assets/flags/de.png?inline'
import ptFlag from './assets/flags/pt.png?inline'
import esFlag from './assets/flags/es.png?inline'
import itFlag from './assets/flags/it.png?inline'
import frFlag from './assets/flags/fr.png?inline'
import euFlag from './assets/flags/eu.png?inline'

const countries = {
  Deutschland: ['Deutschland', deFlag],
  Portugal: ['Portugal', ptFlag],
  Spanien: ['Spanien', esFlag],
  Italien: ['Italien', itFlag],
  Frankreich: ['Frankreich', frFlag],
  Europa: ['Europa', euFlag],
  Weltweit: ['Weltweit', null],
}
export const country = (region) => countries[region] || [region || 'Unbekannt', null]

export function leagueCode(league) {
  const name = league.name || ''
  if (/^([12]) Bundesliga (Herren|Damen)/i.test(name)) {
    const [, level, gender] = name.match(/^([12]) Bundesliga (Herren|Damen)/i)
    return level + (gender.toLowerCase() === 'herren' ? 'H' : 'D')
  }
  if (/^DRIV Pokal (Herren|Damen)/i.test(name)) return 'DP'
  if (/^Supercup/i.test(name)) return 'SC'
  if (/^Regionalliga/i.test(name)) return 'RL'
  if (/^Rookies/i.test(name)) return 'RK'
  if (/^Länderpokal/i.test(name)) return 'LP'
  if (/^[A-D]-Jugend/i.test(name)) return name[0].toUpperCase() + 'J'
  if (/^Junioren/i.test(name)) return 'JN'
  if (league.id === 'fpp-493') return 'CP'
  if (league.id === 'ok-liga') return 'OK'
  if (league.id === 'serie-a1') return 'A1'
  if (league.id === 'nationale-1') return 'N1'
  if (league.id === 'em' || league.id === 'em-women') return 'EM'
  if (league.id === 'wm') return 'WM'
  if (league.id === 'champions' || league.id === 'champions-women') return 'CL'
  if (league.id === 'cup' || league.id === 'cup-women') return 'CUP'
  if (league.id === 'trophy') return 'TR'
  return name.split(/\s+/).map((word) => word[0] || '').join('').slice(0, 3).toUpperCase() || 'RH'
}

const normalize = (value) => String(value || '')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLocaleLowerCase('de')
  .replace(/[^a-z0-9]+/g, ' ').trim()
const candidates = clubLogos.flatMap((entry) =>
  entry.aliases.map((alias) => ({ key: normalize(alias), file: entry.file })),
).filter(({ key }) => key.length >= 5).sort((a, b) => b.key.length - a.key.length)

export function teamLogo(team) {
  const names = [team?.club?.name, team?.name].filter(Boolean).map(normalize)
  for (const name of names) {
    const match = candidates.find(({ key }) => name === key || name.startsWith(key + ' '))
    if (match) return import.meta.env.BASE_URL + 'logos/' + match.file
  }
  return team?.logo || null
}
