import { mkdir, writeFile } from 'node:fs/promises'
import { load } from '../backend/node_modules/cheerio/dist/esm/index.js'

const root = new URL('../mobile/public/logos/', import.meta.url)
const manifest = new URL('../mobile/src/club-logos.json', import.meta.url)
const sources = [
  ['https://rollhockey.de/rollhockey-vereine/', 'img.swiper-slide-image', 'de'],
  ['https://hp.fpp.pt/Classificacao/493', 'img.team-logo', 'pt'],
]
const aliases = {
  'SG Blue Lions': ['RSC Gera Blue Lions'],
  'SG Darmstadt': ['SG Darmstadt'],
  'Logo IGR Remscheid': ['IGR Remscheid', 'IGR White Tigers', 'IGR Blue Panthers'],
  'TuS Düsseldorf-Nord': ['TuS Düsseldorf-Nord', 'TuS Düsseldorf'],
  'Hülser SV Krefeld': ['Hülser SV Krefeld', 'HSV Krefeld'],
  'RSC Cronenberg': ['RSC Cronenberg', 'RSC Crononeberg'],
  'Vereinslogo Böhlitz Ehrenberg': ['RHC Aufbau Böhlitz-Ehrenberg', 'Aufbau Böhlitz-Ehrenberg'],
  'Vereinslogo 1860 München': ['TSG 1860 München'],
  'Vereinslogo ESV Ansbach': ['ESV Ansbach-Eyb'],
  'Vereinslogo Vorwärts Frankfurt': ['TSG Vorwärts Frankfurt'],
  'Vereinslogo SC Medizin Erfurt': ['SC Medizin Erfurt'],
  'Vereinslogo Motor Falkensee': ['Motor Falkensee'],
  'Vereinslogo SpVgg Herten': ['RSpVgg Herten'],
  'Vereinslogo Konstanzer REC': ['Konstanzer REC'],
  'Vereinslogo Haldensleber SC': ['Haldensleber SC'],
  'Vereinslogo TSG Darmstadt': ['TSG Darmstadt'],
  'Vereinslogo OSC Berlin': ['OSC Berlin'],
  'Vereinslogo RRV Gottmadingen': ['RRV Gottmadingen'],
  'Vereinslogo SCC Berlin': ['SCC Berlin'],
  'Vereinslogo RSC Mainzspitze': ['RSC Mainspitze'],
  'Vereinslogo Viktoria Lauenau': ['Viktoria Lauenau'],
  'Vereinslogo SV Altencelle': ['SV Altencelle'],
  'Vereinslogo ERV Schweinfurt': ['ERV Schweinfurt'],
  'Vereinslogo RSV Weil': ['RSV Weil'],
  'Vereinslogo GRSC Mönchengladbach': ['GRSC Mönchengladbach'],
  'Vereinslogo ERSC Schwerte': ['ERSC Schwerte'],
  'Vereinslogo SV Allstedt': ['SV Allstedt'],
  'J. Pacense / Des Compagnons': ['Juventude Pacense', 'Juventude de Pacense', 'J. Pacense'],
  'OC Barcelos SAD': ['OC Barcelos SAD', 'OC Barcelos'],
  'HC Braga SAD/SPORMEX': ['HC Braga'],
  "Riba d' Ave HC / CSJ Group": ['Riba d Ave HC', 'Riba d\'Ave HC'],
  'UD Oliveirense / Simoldes': ['UD Oliveirense'],
  'AD Valongo / Colquímica': ['AD Valongo'],
  'SCT / UP TOMAR': ['SC Tomar', 'SCT Tomar'],
}
const slug = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
const fetchPage = async (url) => {
  const response = await fetch(url, { signal: AbortSignal.timeout(20000) })
  if (!response.ok) throw Error(`${url}: HTTP ${response.status}`)
  return load(await response.text())
}
await mkdir(root, { recursive: true })
const wseLogo = 'https://europe.worldskate.org/wp-content/uploads/2023RH_WSECL_Identity.png'
const wseResponse = await fetch(wseLogo, { signal: AbortSignal.timeout(20000) })
if (!wseResponse.ok) throw Error(`WSE-Logo: HTTP ${wseResponse.status}`)
await writeFile(new URL('wse-champions-league.png', root), new Uint8Array(await wseResponse.arrayBuffer()))
const entries = []
for (const [pageUrl, selector, country] of sources) {
  const $ = await fetchPage(pageUrl)
  const elements = $(selector).toArray()
  const chosen = country === 'de'
    ? [...elements, ...$('img').filter((_, element) => $(element).attr('alt') === 'RSC Darmstadt').toArray()]
    : elements
  for (const [index, element] of chosen.entries()) {
    const img = $(element)
    let name = country === 'de' ? img.attr('alt') : img.parent().parent().text().trim()
    if (!name && country === 'de' && index === 3) name = 'SG Darmstadt'
    if (!name) continue
    const source = img.attr('data-src') || img.attr('src')
    const url = new URL(source, pageUrl)
    if (!['rollhockey.de', 'plataforma.fpp.pt'].includes(url.hostname) || url.protocol !== 'https:') continue
    const response = await fetch(url, { signal: AbortSignal.timeout(20000) })
    if (!response.ok) { console.warn('Fehlt:', name, response.status); continue }
    const type = response.headers.get('content-type')?.split(';')[0]
    const extension = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' }[type]
    if (!extension) { console.warn('Bildformat fehlt:', name, type); continue }
    const bytes = new Uint8Array(await response.arrayBuffer())
    if (bytes.length > 1_000_000) { console.warn('Bild zu groß:', name); continue }
    const file = `${country}-${slug(name)}.${extension}`
    await writeFile(new URL(file, root), bytes)
    entries.push({ name, aliases: aliases[name] || [name.replace(/^Vereinslogo |^Logo /, '')], country, file, source: url.href })
    console.log(name, file)
  }
}
await writeFile(manifest, JSON.stringify(entries, null, 2) + '\n')
console.log(`${entries.length} Vereinslogos gespeichert.`)
