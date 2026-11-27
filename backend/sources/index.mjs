import rows from './driv-catalog.json' with { type: 'json' }
import { driv } from './driv.mjs'
import { fpp } from './fpp.mjs'
import { euro, finals } from './euro.mjs'
import { wse, cups } from './wse.mjs'

export const adapters = { driv, fpp, wse, euro }
const german = rows.map(({ league, name, seasonId, group, season }) => ({
  id: 'driv-' + seasonId + '-' + league,
  source: league ? 'driv' : 'portal',
  note: league
    ? undefined
    : 'Die Liga-Plattform führt diesen Wettbewerb bisher ohne Feed-Kennung.',
  league,
  seasonId,
  season,
  name,
  group,
  series: ['driv', group, name].join('/'),
  region: 'Deutschland',
  url: process.env.DRIV_PORTAL_URL + '/lm/saison/' + seasonId + (league ? '/liga/' + league : ''),
}))
const portals = [
  [
    'ok-liga',
    'OK Liga',
    'Spanien',
    'https://www.hockeypatines.fep.es/',
    'Die RFEP verlangt für den automatischen Import eine ausdrückliche Freigabe.',
  ],
  [
    'serie-a1',
    'Serie A1',
    'Italien',
    'https://www.hockeypista.fisr.it/?liga=1896&vista=clasificaciones',
  ],
  [
    'nationale-1',
    'Nationale 1',
    'Frankreich',
    'https://ffroller-skateboard.fr/module-de-resultats-rink_hockey/',
  ],
  [
    'wm',
    'Weltmeisterschaften',
    'Weltweit',
    'https://www.rinkhockey.worldskate.org/',
  ],
].map(([id, name, region, url, note]) => ({
  id,
  name,
  region,
  url,
  series: id,
  source: 'portal',
  note:
    note ||
    'Die Ergebnisse sind beim Verband verfügbar. Ein automatischer Import ist noch nicht angebunden.',
}))
export const catalog = [
  ...german,
  {
    id: 'fpp-493',
    name: 'Campeonato Placard',
    region: 'Portugal',
    season: '2026/27',
    series: 'fpp-placard',
    group: 'Fase Regular',
    source: 'fpp',
    url: process.env.FPP_URL + '/Competicao/493',
  },
  ...cups,
  ...finals,
  ...portals,
]

export { fetchText } from '../upstream.mjs'
