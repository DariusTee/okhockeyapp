import clubLogos from './club-logos.json'

const countries = {
  Deutschland: ['Deutschland', '🇩🇪'],
  Portugal: ['Portugal', '🇵🇹'],
  Spanien: ['Spanien', '🇪🇸'],
  Italien: ['Italien', '🇮🇹'],
  Frankreich: ['Frankreich', '🇫🇷'],
  Europa: ['Europa', '🇪🇺'],
  Weltweit: ['Weltweit', '🌍'],
}
export const country = (region) => countries[region] || [region || 'Unbekannt', '🌐']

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
