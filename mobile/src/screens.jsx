import React, { useState } from 'react'
import { CalendarDays, Search, Star, Bell, LogOut, Heart } from 'lucide-react'
import { api, native, connectPush } from './api'
import { country } from './identity'
import {
  Back,
  Empty,
  Heading,
  Section,
  MatchList,
  LeagueList,
  Hero,
  Calendar,
  Controls,
  Source,
  Mark,
  Flag,
  LeagueMark,
  statuses,
  kinds,
  clock,
  fmt,
  dayKey,
  href,
} from './ui'
export function Home({ data: d, leagues }) {
  const live = d.live[0],
    next = [...d.today, ...d.upcoming].find(
      (m) =>
        m.status === 'scheduled' &&
        m.kickoff &&
        new Date(m.kickoff) >= new Date(),
    ),
    m = live || next || d.recent[0]
  return (
    <>
      <Heading
        title="Übersicht"
        meta={fmt(new Date(), {
          weekday: 'long',
          day: 'numeric',
          month: 'long',
        })}
        action={
          <a className="iconbtn" href="#/spiele" aria-label="Spielkalender">
            <CalendarDays />
          </a>
        }
      />
      <Hero
        match={m}
        competition={leagues.find((c) => c.id === m?.competition)}
        mode={
          live ? 'Jetzt live' : next ? 'Nächstes Spiel' : 'Letztes Ergebnis'
        }
      />
      {d.live.length > 0 && (
        <Section title="Jetzt live">
          <MatchList matches={d.live} />
        </Section>
      )}
      {d.following.length > 0 && (
        <Section title="Deine Favoriten spielen">
          <MatchList matches={d.following} />
        </Section>
      )}
      <Section title="Heute" link="#/spiele">
        <MatchList
          matches={d.today.slice(0, 8)}
          empty="Für heute sind keine Spiele gemeldet."
        />
      </Section>
      <Section title="Demnächst">
        <MatchList matches={d.upcoming} />
      </Section>
      <Section title="Letzte Ergebnisse">
        <MatchList matches={d.recent} />
      </Section>
      <Section title="Wettbewerbe" link="#/wettbewerbe">
        <LeagueList items={d.competitions} />
      </Section>
    </>
  )
}
export function LeagueBrowser({ leagues }) {
  const [q, search] = useState(''),
    [region, setRegion] = useState('Alle'),
    seasons = [...new Set(leagues.map((c) => c.season).filter(Boolean))]
      .sort()
      .reverse(),
    [season, setSeason] = useState(seasons[0])
  const filtered = leagues.filter(
    (c) =>
      (!c.season || c.season === season) &&
      (region === 'Alle' || region === c.region) &&
      [c.name, c.group, c.region]
        .join(' ')
        .toLocaleLowerCase('de')
        .includes(q.trim().toLocaleLowerCase('de')),
  )
  return (
    <>
      <Heading title="Wettbewerbe" />
      <label className="search">
        <Search size={19} />
        <input
          placeholder="Liga oder Region suchen"
          aria-label="Wettbewerbe suchen"
          value={q}
          onChange={(e) => search(e.target.value)}
        />
      </label>
      <div className="filters">
        <select
          aria-label="Region"
          value={region}
          onChange={(e) => setRegion(e.target.value)}
        >
          {['Alle', ...new Set(leagues.map((c) => c.region))].map((r) => (
            <option key={r}>{r}</option>
          ))}
        </select>
        <select
          aria-label="Saison"
          value={season}
          onChange={(e) => setSeason(e.target.value)}
        >
          {seasons.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </div>
      <LeagueList items={filtered} />
    </>
  )
}
function DataTable({ headers, rows }) {
  if (!rows?.length)
    return <Empty>Der Verband hat hierzu keine Daten geliefert.</Empty>
  return (
    <div className="tablebox">
      <table>
        <thead>
          <tr>
            {headers.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((v, j) => (
                <td key={j}>{v ?? '–'}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
export function League({ data: c, ...controls }) {
  const [view, choose] = useState(
      c.games.length && c.games.every((m) => m.status === 'final')
        ? 'Ergebnisse'
        : 'Spielplan',
    ),
    tabs = [
      'Spielplan',
      'Ergebnisse',
      'Tabelle',
      'Teams',
      ...(c.scorers?.length ? ['Torschützen'] : []),
      ...(c.history.length ? ['Historie'] : []),
    ]
  const teams = [
    ...new Map(
      c.games.flatMap((m) => [m.home, m.away]).map((t) => [t.id, t]),
    ).values(),
  ].sort((a, b) => a.name.localeCompare(b.name))
  return (
    <>
      <Back to="#/wettbewerbe" />
      <Heading
        title={c.name}
        meta={<><Flag region={c.region} /> {[country(c.region)[0], c.group, c.season].filter(Boolean).join(' · ')}</>}
        action={<LeagueMark league={c} large />}
      />
      {['champions', 'champions-women'].includes(c.id) && <img className="league-art" src={import.meta.env.BASE_URL + 'logos/wse-champions-league.png'} alt="Offizielles WSE Champions League Motiv" />}
      <Controls {...controls} scope="competition" id={c.id} name={c.name} />
      {c.source === 'portal' ? (
        <Empty>{c.note}</Empty>
      ) : (
        <>
          <div className="pills">
            {tabs.map((t) => (
              <button
                key={t}
                className={t === view ? 'active' : ''}
                aria-pressed={t === view}
                onClick={() => choose(t)}
              >
                {t}
              </button>
            ))}
          </div>
          {view === 'Spielplan' && (
            <MatchList matches={c.games.filter((m) => m.status !== 'final')} />
          )}
          {view === 'Ergebnisse' && (
            <MatchList
              matches={c.games.filter((m) => m.status === 'final').reverse()}
              empty="Noch keine Ergebnisse gemeldet."
            />
          )}
          {view === 'Tabelle' && (
            <DataTable
              headers={['#', 'Mannschaft', 'Sp.', 'Tore', 'Pkt.']}
              rows={c.rankings}
            />
          )}
          {view === 'Torschützen' && (
            <DataTable
              headers={['#', 'Name', 'Verein', 'Tore']}
              rows={c.scorers}
            />
          )}
          {view === 'Historie' && <LeagueList items={c.history} />}
          {view === 'Teams' &&
            (teams.length ? (
              teams.map((t) => <Team key={t.id} team={t} {...controls} />)
            ) : (
              <Empty>Keine Mannschaften gemeldet.</Empty>
            ))}
        </>
      )}
      {c.note && c.source !== 'portal' && <p className="empty">{c.note}</p>}
      {c.error && (
        <p role="status">
          Quelle vorübergehend nicht erreichbar. Letzter Abruf{' '}
          {fmt(c.updated, { dateStyle: 'short', timeStyle: 'short' })}.
        </p>
      )}
      <Source url={c.url} />
    </>
  )
}
function Team({ team: t, ...p }) {
  return (
    <article className="team">
      <div className="team-title">
        <Mark team={t} />
        <b>{t.name}</b>
      </div>
      <Controls {...p} scope="team" id={t.id} name={t.name} />
      {t.club && (
        <details>
          <summary>Verein · {t.club.name}</summary>
          <Controls {...p} scope="club" id={t.club.id} name={t.club.name} />
        </details>
      )}
    </article>
  )
}
export function Game({ data: m, ...p }) {
  const d = m.detail,
    live =
      m.liveAvailable &&
      Date.now() - m.detailAt < 120000 &&
      ['live', 'halftime'].includes(m.status)
  return (
    <>
      <Back to={href('liga', m.competition)} />
      <div className="match-header">
        <a href={href('liga', m.competition)}>{m.competitionInfo.name}</a>
        <h1 className="sr-only">
          {m.home.name} – {m.away.name}
        </h1>
        <div className="scoreboard">
          <div>
            <Mark team={m.home} large />
            <b>{m.home.name}</b>
          </div>
          <strong>{m.score ? m.score.join(' : ') : clock(m.kickoff)}</strong>
          <div>
            <Mark team={m.away} large />
            <b>{m.away.name}</b>
          </div>
        </div>
        <span className="badge">
          <i />
          {!live && ['live', 'halftime'].includes(m.status)
            ? 'Letzter Livestand'
            : statuses[m.status]}
          {live && m.clock ? ' · ' + m.clock : ''}
        </span>
        <p>
          {m.kickoff
            ? fmt(m.kickoff, { dateStyle: 'full', timeStyle: 'short' })
            : m.matchDay
              ? fmt(m.matchDay + 'T12:00:00', { dateStyle: 'full' }) +
                ' · Uhrzeit offen'
              : 'Termin offen'}
          {m.venue ? ' · ' + m.venue : ''}
        </p>
      </div>
      <Controls
        scope="game"
        id={m.id}
        name={m.home.name + ' – ' + m.away.name}
        {...p}
      />
      <Section title="Liveticker">
        {!live && (
          <Empty>
            {m.status === 'final'
              ? 'Spiel beendet.'
              : 'Für dieses Spiel sind derzeit keine bestätigten Live-Daten verfügbar.'}
          </Empty>
        )}
        {d?.messages?.length > 0 && <Timeline items={d.messages} />}
      </Section>
      {d?.events?.length > 0 && (
        <Section title="Spielereignisse">
          <Timeline items={d.events} />
        </Section>
      )}
      {m.stream && (
        <a
          className="primary source"
          href={m.stream}
          target="_blank"
          rel="noreferrer"
        >
          Offiziellen Livestream öffnen
        </a>
      )}
      <Section title="Mannschaften">
        {[m.home, m.away].map((t, i) => (
          <React.Fragment key={i}>
            <Team team={t} {...p} />
            {d?.[i ? 'away' : 'home']?.length > 0 && (
              <ul className="lineup">
                {d[i ? 'away' : 'home'].map((a, j) => (
                  <li key={j}>
                    <small>{a.number}</small>
                    {a.name}
                  </li>
                ))}
              </ul>
            )}
          </React.Fragment>
        ))}
      </Section>
      <Source url={m.url} />
    </>
  )
}
function Timeline({ items }) {
  return (
    <ol className="timeline">
      {items.map((e, i) => (
        <li key={i}>
          <time>{e.time || '•'}</time>
          <span>{e.text}</span>
        </li>
      ))}
    </ol>
  )
}
export function Favorites({ me, mutate }) {
  return (
    <>
      <Heading title="Favoriten" />
      {!me ? (
        <div className="panel">
          <Heart />
          <h2>Deine Vereine und Ligen</h2>
          <p>Melde dich an, um deine Auswahl auf allen Geräten zu sehen.</p>
          <a className="primary" href="#/profil">
            Zum Profil
          </a>
        </div>
      ) : (
        <>
          {[
            ['competition', 'Wettbewerbe'],
            ['club', 'Vereine'],
            ['team', 'Mannschaften'],
          ].map(([scope, title]) => (
            <Section key={scope} title={title}>
              {me.favorites.some((f) => f.scope === scope) ? (
                <div className="list">
                  {me.favorites
                    .filter((f) => f.scope === scope)
                    .map((f) => (
                      <div className="favrow" key={f.target}>
                        {scope === 'competition' ? (
                          <a href={href('liga', f.target)}>{f.label}</a>
                        ) : (
                          <b>{f.label}</b>
                        )}
                        <button
                          aria-label={f.label + ' entfernen'}
                          onClick={() => mutate('/me/favorite', 'DELETE', f)}
                        >
                          <Star size={17} fill="currentColor" />
                        </button>
                      </div>
                    ))}
                </div>
              ) : (
                <Empty>Noch keine Auswahl.</Empty>
              )}
            </Section>
          ))}
          <a className="source" href="#/wettbewerbe">
            Wettbewerbe und Mannschaften entdecken
          </a>
        </>
      )}
    </>
  )
}
export function Profile({
  me,
  leagues = [],
  onSession,
  onExit,
  theme,
  changeTheme,
  notify,
  onRules,
}) {
  const [mode, setMode] = useState('login'),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(''),
    [deleting, setDeleting] = useState(false),
    [pushEnabled, setPush] = useState(localStorage.pushEnabled === '1')
  const switchMode = (m) => {
    setMode(m)
    setMessage('')
  }
  async function submit(e) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const b = Object.fromEntries(form)
    if (mode === 'register') {
      b.leagues = form.getAll('leagues')
      if (!b.leagues.length) {
        setMessage('Bitte wähle mindestens eine Liga aus.')
        return
      }
    }
    setBusy(true)
    setMessage('')
    try {
      if (me) {
        await api('/me', 'DELETE', { password: b.password })
        await onExit()
        setDeleting(false)
        setMessage('Dein Konto wurde gelöscht.')
      } else if (mode === 'forgot') {
        await api('/auth/forgot', 'POST', { email: b.email })
        setMode('reset')
        setMessage(
          'Wenn die Adresse registriert ist, erhältst du einen Code per E-Mail.',
        )
      } else if (mode === 'reset') {
        await api('/auth/reset', 'POST', b)
        setMode('login')
        setMessage('Passwort geändert. Du kannst dich jetzt anmelden.')
      } else await onSession(await api('/auth/' + mode, 'POST', b))
    } catch (e) {
      setMessage(e.message)
    } finally {
      setBusy(false)
    }
  }
  const leagueChoices = leagues.filter((league) =>
    !league.season || !leagues.some((other) =>
      other.series === league.series && other.season > league.season,
    ),
  ).sort((a, b) =>
    (a.region || '').localeCompare(b.region || '', 'de') ||
    a.name.localeCompare(b.name, 'de'),
  )
  return (
    <>
      <Heading title="Profil" />
      {me ? (
        <div className="panel">
          <p className="eyebrow">Angemeldet als</p>
          <h2 className="email">{me.email}</h2>
          <button
            onClick={async () => {
              try {
                await api('/logout', 'POST')
                await onExit()
              } catch (e) {
                notify(e.message)
              }
            }}
          >
            <LogOut size={16} />
            Abmelden
          </button>
        </div>
      ) : (
        <div className="panel">
          <h2>
            {
              {
                login: 'Anmelden',
                register: 'Konto erstellen',
                forgot: 'Passwort vergessen',
                reset: 'Passwort zurücksetzen',
              }[mode]
            }
          </h2>
          <form onSubmit={submit}>
            <label>
              E-Mail
              <input name="email" type="email" autoComplete="email" required />
            </label>
            {mode === 'reset' && (
              <label>
                Code aus der E-Mail
                <input name="code" autoComplete="one-time-code" required />
              </label>
            )}
            {mode !== 'forgot' && (
              <label>
                {mode === 'reset' ? 'Neues Passwort' : 'Passwort'}
                <input
                  name="password"
                  type="password"
                  minLength={mode === 'login' ? 1 : 10}
                  autoComplete={
                    mode === 'login' ? 'current-password' : 'new-password'
                  }
                  required
                />
              </label>
            )}
            {mode === 'register' && (
              <fieldset className="league-choices">
                <legend>Welche Ligen interessieren dich?</legend>
                <p>{leagueChoices.length ? 'Wähle eine oder mehrere Ligen. Du kannst deine Favoriten später ändern.' : 'Ligen werden geladen. Bitte prüfe deine Verbindung, falls die Liste leer bleibt.'}</p>
                <div className="league-choice-list">
                  {leagueChoices.map((league) => (
                    <label key={league.id} className="league-choice">
                      <input type="checkbox" name="leagues" value={league.id} />
                      <LeagueMark league={league} />
                      <span><b>{league.name}</b><small><Flag region={league.region} /> {country(league.region)[0]}{league.group ? ' · ' + league.group : ''}</small></span>
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            <button className="primary" disabled={busy || (mode === 'register' && !leagueChoices.length)}>
              {
                {
                  login: 'Anmelden',
                  register: 'Konto erstellen',
                  forgot: 'Code anfordern',
                  reset: 'Passwort speichern',
                }[mode]
              }
            </button>
          </form>
          <div className="authlinks">
            {mode !== 'login' && (
              <button onClick={() => switchMode('login')}>Zur Anmeldung</button>
            )}
            {mode === 'login' && (
              <>
                <button onClick={() => switchMode('register')}>
                  Konto erstellen
                </button>
                <button onClick={() => switchMode('forgot')}>
                  Passwort vergessen?
                </button>
              </>
            )}
            {mode === 'forgot' && (
              <button onClick={() => switchMode('reset')}>
                Code bereits erhalten
              </button>
            )}
          </div>
        </div>
      )}
      {message && (
        <p className="notice" role="status">
          {message}
        </p>
      )}
      <Section title="Darstellung">
        <div className="segmented">
          {[
            ['system', 'System'],
            ['light', 'Hell'],
            ['dark', 'Dunkel'],
          ].map(([v, l]) => (
            <button
              key={v}
              aria-pressed={theme === v}
              onClick={() => changeTheme(v)}
            >
              {l}
            </button>
          ))}
        </div>
      </Section>
      {me && (
        <>
          <Section title="Mitteilungen">
            <div className="panel">
              <p>
                {native
                  ? 'Spielereignisse auf diesem Gerät empfangen.'
                  : 'Push-Mitteilungen empfängst du mit der Android- oder iOS-App.'}
              </p>
              {native && (
                <button
                  onClick={async () => {
                    try {
                      if (pushEnabled) {
                        await api('/me/device', 'DELETE', {})
                        localStorage.removeItem('pushEnabled')
                        setPush(false)
                      } else {
                        await connectPush()
                        setPush(true)
                      }
                    } catch (e) {
                      notify(e.message)
                    }
                  }}
                >
                  <Bell size={16} />
                  {pushEnabled
                    ? 'Auf diesem Gerät deaktivieren'
                    : 'Auf diesem Gerät aktivieren'}
                </button>
              )}
              {me.subscriptions.map((s) => (
                <button
                  key={s.scope + s.target}
                  onClick={() =>
                    onRules({
                      ...s,
                      label:
                        me.favorites.find((f) => f.target === s.target)
                          ?.label || s.target,
                    })
                  }
                >
                  {me.favorites.find((f) => f.target === s.target)?.label ||
                    s.target}{' '}
                  · {s.events.length} Ereignisse
                </button>
              ))}
            </div>
          </Section>
          <Section title="Kontodaten">
            <button className="danger" onClick={() => setDeleting(!deleting)}>
              Konto löschen
            </button>
            {deleting && (
              <form className="panel" onSubmit={submit}>
                <p>
                  Dein Konto, deine Sitzungen, Favoriten und Push-Einstellungen
                  werden dauerhaft gelöscht.
                </p>
                <label>
                  Passwort zur Bestätigung
                  <input
                    type="password"
                    name="password"
                    autoComplete="current-password"
                    required
                  />
                </label>
                <button disabled={busy} className="danger">
                  Endgültig löschen
                </button>
              </form>
            )}
          </Section>
        </>
      )}
      {native && !import.meta.env.VITE_API_URL && !me && (
        <Section title="Server">
          <button
            onClick={() => {
              localStorage.removeItem('serverOrigin')
              location.reload()
            }}
          >
            Server wechseln
          </button>
        </Section>
      )}
      <Section title="Datenschutz">
        <div className="panel">
          <p>
            Spielinformationen sind ohne Konto zugänglich. Für dein Konto
            speichert OKHockey E-Mail, Passwort-Hash, Sitzungen und deine
            Auswahl. Push übermittelt Gerätetoken und Spielmitteilungen an Apple
            oder Google. Vereinsbilder können vom jeweiligen Verband geladen
            werden.
          </p>
          {import.meta.env.VITE_PRIVACY_URL && (
            <a
              className="source"
              href={import.meta.env.VITE_PRIVACY_URL}
              target="_blank"
              rel="noreferrer"
            >
              Datenschutzerklärung
            </a>
          )}
        </div>
      </Section>
    </>
  )
}
export function Rules({ rule, me, save, close }) {
  const current = me.subscriptions.find(
    (s) => s.scope === rule.scope && s.target === rule.target,
  )
  const [selected, setSelected] = useState(current?.events || []),
    [busy, setBusy] = useState(false)
  return (
    <div className="overlay">
      <div
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Mitteilungen"
      >
        <p className="eyebrow">{rule.label}</p>
        <h2>Mitteilungen</h2>
        <p className="rule-help">
          Die Auswahl für ein Spiel hat Vorrang vor Mannschaft und Wettbewerb.
          Eine leere Auswahl schaltet alle Ereignisse hier stumm.
        </p>
        {Object.entries(kinds).map(([k, v]) => (
          <label className="switch" key={k}>
            {v}
            <input
              type="checkbox"
              checked={selected.includes(k)}
              onChange={() =>
                setSelected(
                  selected.includes(k)
                    ? selected.filter((x) => x !== k)
                    : [...selected, k],
                )
              }
            />
          </label>
        ))}
        <div className="controls">
          {current && (
            <button
              disabled={busy}
              onClick={async () => {
                if (await save('/me/subscription', 'DELETE', rule)) close()
              }}
            >
              Übergeordnete Auswahl verwenden
            </button>
          )}
          <button onClick={close}>Abbrechen</button>
          <button
            className="primary"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              try {
                if (
                  await save('/me/subscription', 'PUT', {
                    ...rule,
                    events: selected,
                  })
                )
                  close()
              } finally {
                setBusy(false)
              }
            }}
          >
            Speichern
          </button>
        </div>
      </div>
    </div>
  )
}
