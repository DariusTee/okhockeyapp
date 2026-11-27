import React from 'react'
import {
  ArrowLeft,
  ChevronRight,
  Star,
  Bell,
  CalendarDays,
  Radio,
  Shield,
  Globe2,
  ArrowUpRight,
} from 'lucide-react'
import { country, leagueCode, teamLogo } from './identity'
import leagueLogos from './league-logos.json'
export const statuses = {
  scheduled: 'Angesetzt',
  live: 'Live',
  halftime: 'Halbzeit',
  final: 'Beendet',
  postponed: 'Verlegt',
  cancelled: 'Abgesagt',
}
export const kinds = {
  upcoming: 'Vor dem Spiel',
  start: 'Anpfiff',
  goal: 'Tore',
  halftime: 'Halbzeit',
  end: 'Spielende',
  correction: 'Ergebniskorrekturen',
  rescheduled: 'Spielverlegungen',
}
export const fmt = (date, opts) =>
  date ? new Intl.DateTimeFormat('de-DE', opts).format(new Date(date)) : 'Offen'
export const clock = (date) => fmt(date, { hour: '2-digit', minute: '2-digit' })
export const shortDate = (date) =>
  fmt(date, { day: '2-digit', month: '2-digit' })
export const dayKey = (d = new Date()) =>
  [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-')
export function moveDay(key, n) {
  const d = new Date(key + 'T12:00:00')
  d.setDate(d.getDate() + n)
  return dayKey(d)
}
export const href = (type, id) =>
  '#/' + type + (id ? '/' + encodeURIComponent(id) : '')
export function Back({ to }) {
  return (
    <a className="back" href={to}>
      <ArrowLeft size={17} /> Zurück
    </a>
  )
}
export function Empty({ children }) {
  return <p className="empty">{children}</p>
}
export function Heading({ title, meta, action }) {
  return (
    <header className="pagehead">
      <div>
        {meta && <p className="eyebrow">{meta}</p>}
        <h1>{title}</h1>
      </div>
      {action}
    </header>
  )
}
export function Section({ title, children, link }) {
  return (
    <section>
      <div className="section-title">
        <h2>{title}</h2>
        {link && (
          <a href={link}>
            Alle <ChevronRight size={15} />
          </a>
        )}
      </div>
      {children}
    </section>
  )
}
export function Mark({ team, large = false }) {
  const logo = teamLogo(team)
  const [failed, setFailed] = React.useState(false)
  React.useEffect(() => setFailed(false), [logo])
  return (
    <span className={'mark ' + (large ? 'large' : '')}>
      {logo && !failed ? (
        <img src={logo} alt="" loading="lazy" onError={() => setFailed(true)} />
      ) : (
        <Shield size={large ? 30 : 17} strokeWidth={1.5} />
      )}
    </span>
  )
}
export function Flag({ region }) {
  const [name, src] = country(region)
  if (!src) return <Globe2 className="country-flag" size={18} role="img" aria-label={name} />
  return <img className="country-flag" src={src} alt={name === 'Europa' ? 'Europaflagge' : `Flagge ${name}`} />
}
export function LeagueMark({ league, large = false }) {
  const bundesliga = league.region === 'Deutschland' && /\bBundesliga\b/i.test(league.name)
  const official = leagueLogos.find((entry) => entry.id === (bundesliga ? 'bundesliga' : league.id))
  const [failed, setFailed] = React.useState(false)
  React.useEffect(() => setFailed(false), [official?.file])
  if (official && !failed) {
    const dark = ['champions', 'em', 'em-women', 'fpp-493'].includes(league.id)
    return (
      <span className={'league-logo' + (large ? ' large' : '') + (bundesliga ? ' bundesliga' : '')} style={{ backgroundColor: dark ? '#10172e' : '#fff' }} aria-hidden="true">
        <img src={import.meta.env.BASE_URL + 'league-logos/' + official.file} alt="" loading="lazy" onError={() => setFailed(true)} />
      </span>
    )
  }
  const color = {
    Deutschland: '#a52430', Portugal: '#087058', Spanien: '#ab362a',
    Italien: '#32647f', Frankreich: '#344a8c', Europa: '#173b83',
    Weltweit: '#32515e',
  }[league.region] || '#38505a'
  return (
    <span className={'league-badge' + (large ? ' large' : '')} style={{ '--badge-color': color }} aria-hidden="true">
      <small>OKH</small><b>{leagueCode(league)}</b>
    </span>
  )
}
export function MatchList({ matches, empty = 'Keine Spiele gemeldet.' }) {
  if (!matches?.length) return <Empty>{empty}</Empty>
  return (
    <div className="list">
      {matches.map((m) => (
        <a key={m.id} href={href('spiel', m.id)} className="match">
          <div className="when">
            <b>{clock(m.kickoff)}</b>
            <small>
              {shortDate(m.kickoff || (m.matchDay && m.matchDay + 'T12:00:00'))}
            </small>
          </div>
          <div className="sides">
            {[m.home, m.away].map((t, i) => (
              <span key={i}>
                <Mark team={t} />
                {t.name}
              </span>
            ))}
          </div>
          <div className="result">
            {m.score ? (
              m.score.map((v, i) => <b key={i}>{v}</b>)
            ) : (
              <small>{statuses[m.status]}</small>
            )}
          </div>
          <ChevronRight size={14} />
        </a>
      ))}
    </div>
  )
}
export function LeagueList({ items }) {
  if (!items.length) return <Empty>Keine passenden Wettbewerbe.</Empty>
  return (
    <div className="list">
      {items.map((c) => (
        <a className="league" key={c.id} href={href('liga', c.id)}>
          <LeagueMark league={c} />
          <span>
            <b>{c.name}</b>
            <small>
              <Flag region={c.region} /> {[country(c.region)[0], c.group, c.season].filter(Boolean).join(' · ')}
            </small>
          </span>
          <ChevronRight size={17} />
        </a>
      ))}
    </div>
  )
}
export function Controls({ scope, id, name, me, mutate, onRules }) {
  const active = me?.favorites.some((x) => x.scope === scope && x.target === id)
  const subscribed = me?.subscriptions.some(
    (x) => x.scope === scope && x.target === id && x.events.length,
  )
  return (
    <div className="controls">
      {scope !== 'game' && (
        <button
          className={active ? 'on' : ''}
          onClick={() =>
            mutate('/me/favorite', active ? 'DELETE' : 'PUT', {
              scope,
              target: id,
              label: name,
            })
          }
          aria-pressed={!!active}
        >
          <Star size={16} fill={active ? 'currentColor' : 'none'} />
          {active ? 'Favorit' : 'Merken'}
        </button>
      )}
      {scope !== 'club' && (
        <button
          className={subscribed ? 'on' : ''}
          onClick={() => onRules({ scope, target: id, label: name })}
        >
          <Bell size={16} />
          Mitteilungen
        </button>
      )}
    </div>
  )
}
export function Source({ url }) {
  return (
    <a className="source" href={url} target="_blank" rel="noreferrer">
      Beim Verband öffnen <ArrowUpRight size={15} />
    </a>
  )
}
export function Hero({ match: m, competition, mode }) {
  if (!m)
    return (
      <div className="hero vacant">
        <div className="rink" />
        <Radio size={24} />
        <h2>Spieltag</h2>
        <p>Aktuell ist kein Spiel angekündigt.</p>
      </div>
    )
  return (
    <a className="hero" href={href('spiel', m.id)}>
      <div className="rink" />
      <div className="hero-top">
        <span className="badge">
          <i />
          {mode}
        </span>
        <span>
          {shortDate(m.kickoff || (m.matchDay && m.matchDay + 'T12:00:00'))} ·{' '}
          {clock(m.kickoff)}
        </span>
      </div>
      <p className="hero-league">{competition?.name}</p>
      <div className="hero-team">
        <b>{m.home.name}</b>
        <strong>{m.score?.[0] ?? ''}</strong>
      </div>
      <div className="hero-team">
        <b>{m.away.name}</b>
        <strong>{m.score?.[1] ?? ''}</strong>
      </div>
      <div className="hero-foot">
        Zum Spiel <ChevronRight size={16} />
      </div>
    </a>
  )
}
export function Calendar({ day, select }) {
  return (
    <div className="calendar">
      <div className="calendar-top">
        <b>{fmt(day + 'T12:00:00', { month: 'long', year: 'numeric' })}</b>
        <label className="datepick">
          <CalendarDays size={18} />
          <span>Datum wählen</span>
          <input
            type="date"
            aria-label="Spieldatum"
            value={day}
            onChange={(e) => e.target.value && select(e.target.value)}
          />
        </label>
      </div>
      <div className="strip">
        {[-3, -2, -1, 0, 1, 2, 3].map((i) => {
          const k = moveDay(day, i)
          return (
            <button
              className={i === 0 ? 'selected' : ''}
              aria-pressed={i === 0}
              key={k}
              onClick={() => select(k)}
            >
              <small>{fmt(k + 'T12:00:00', { weekday: 'short' })}</small>
              <b>{Number(k.slice(-2))}</b>
            </button>
          )
        })}
      </div>
    </div>
  )
}
