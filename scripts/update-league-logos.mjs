import { mkdir, writeFile } from 'node:fs/promises'

const entries = [
  { id: 'bundesliga', file: 'rollhockey-bundesliga.png', source: 'https://upload.wikimedia.org/wikipedia/de/8/8a/Logo_Rollhockey_Bundesliga.png', page: 'https://de.wikipedia.org/wiki/Datei:Logo_Rollhockey_Bundesliga.png' },
  { id: 'champions', file: 'wse-champions-men.png', source: 'https://cdn-img.zerozero.pt/img/logos/competicoes/3819_imgbank_wsecl_20250403102158.png', page: 'https://www.playmakerstats.com/competition/liga-dos-campeoes-hoquei-patins/3819' },
  { id: 'champions-women', file: 'wse-champions-women.png', source: 'https://cdn-img.zerozero.pt/img/logos/competicoes/4226_imgbank_wseclw_20230512171800.png', page: 'https://www.zerozero.pt/edicao/wse-champions-league-women-2025-26/204864/noticias' },
  { id: 'cup', file: 'wse-cup.png', source: 'https://www.playmakerstats.com/img/logos/competicoes/3823_imgbank_wsec_20250320103957.png', page: 'https://www.playmakerstats.com/competition/wse-cup' },
  { id: 'cup-women', file: 'wse-cup.png', source: 'https://www.playmakerstats.com/img/logos/competicoes/3823_imgbank_wsec_20250320103957.png', page: 'https://www.playmakerstats.com/competition/wse-cup' },
  { id: 'trophy', file: 'wse-trophy.png', source: 'https://www.playmakerstats.com/img/logos/competicoes/7366_imgbank_wset_20250407110354.png', page: 'https://www.playmakerstats.com/competition/wse-trophy' },
  { id: 'em', file: 'wse-euro.png', source: 'https://cdn-img.zerozero.pt/img/logos/competicoes/3811_imgbank_euro_20230628161752.png', page: 'https://www.playmakerstats.com/competition/europeu-hoquei-patins/3811' },
  { id: 'em-women', file: 'wse-euro.png', source: 'https://cdn-img.zerozero.pt/img/logos/competicoes/3811_imgbank_euro_20230628161752.png', page: 'https://www.playmakerstats.com/competition/europeu-hoquei-patins/3811' },
  { id: 'ok-liga', file: 'ok-liga.png', source: 'https://cdn-img.staticzz.com/img/logos/competicoes/3820_imgbank_d1_20200213151450.png', page: 'https://www.playmakerstats.com/competition/liga-espanhola-hoquei-patins' },
  { id: 'serie-a1', file: 'serie-a1.png', source: 'https://cdn-img.staticzz.com/img/logos/competicoes/3821_imgbank_d1_20200213145821.png', page: 'https://www.zerozero.com.ar/competicion/liga-italiana-hoquei-patins' },
  { id: 'fpp-493', file: 'campeonato-placard.png', source: 'https://cdn-img.staticzz.com/img/logos/edicoes/176469_imgbank_.png', page: 'https://www.zerozero.com.ar/competicion/i-divisao-hoquei-patins' },
]
const directory = new URL('../mobile/public/league-logos/', import.meta.url)
await mkdir(directory, { recursive: true })
const downloaded = new Set()
for (const entry of entries) {
  if (downloaded.has(entry.file)) continue
  const response = await fetch(entry.source, { signal: AbortSignal.timeout(20000) })
  if (!response.ok) throw Error(`${entry.file}: HTTP ${response.status}`)
  const type = response.headers.get('content-type')?.split(';')[0]
  if (type !== 'image/png') throw Error(`${entry.file}: ${type}`)
  const bytes = new Uint8Array(await response.arrayBuffer())
  if (!bytes.length || bytes.length > 1_000_000) throw Error(`${entry.file}: ungültige Bildgröße`)
  await writeFile(new URL(entry.file, directory), bytes)
  downloaded.add(entry.file)
  console.log(entry.file, bytes.length)
}
await writeFile(new URL('../mobile/src/league-logos.json', import.meta.url), JSON.stringify(entries, null, 2) + '\n')
