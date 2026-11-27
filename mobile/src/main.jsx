import React, { useCallback, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  House,
  CalendarDays,
  Trophy,
  Star,
  UserRound,
  RefreshCw,
} from 'lucide-react'
import { api, restore, keep, listenPush, connectPush, native } from './api'
import { App as NativeApp } from '@capacitor/app'
import {
  Home,
  LeagueBrowser,
  League,
  Game,
  Profile,
  Favorites,
  Rules,
} from './screens'
import {
  Calendar,
  Empty,
  Heading,
  MatchList,
  dayKey,
  fmt,
  href,
  Section,
} from './ui'
import { Connection, NeedsServer } from './connection'
import './style.css'
const tabs = [
  ['übersicht', 'Übersicht', House],
  ['spiele', 'Spiele', CalendarDays],
  ['wettbewerbe', 'Wettbewerbe', Trophy],
  ['favoriten', 'Favoriten', Star],
  ['profil', 'Profil', UserRound],
]
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Berlin'
const route = () => {
  try {
    return decodeURIComponent(location.hash.slice(2) || 'übersicht').split('/')
  } catch {
    return ['übersicht']
  }
}
function useData(path, clock, version) {
  const [result, set] = useState({})
  useEffect(() => {
    if (!path) return
    let active = true,
      running = false
    const load = async () => {
      if (running || document.hidden) return
      running = true
      try {
        const data = await api(path)
        if (active) set({ path, data })
      } catch (e) {
        if (active)
          set((prev) => ({
            path,
            data: prev.path === path ? prev.data : null,
            error: e.message,
          }))
      } finally {
        running = false
      }
    }
    load()
    const interval = setInterval(load, clock)
    document.addEventListener('visibilitychange', load)
    window.addEventListener('online', load)
    return () => {
      active = false
      clearInterval(interval)
      document.removeEventListener('visibilitychange', load)
      window.removeEventListener('online', load)
    }
  }, [path, clock, version])
  return result.path === path ? result : {}
}
function App() {
  const [[page, id], setRoute] = useState(route),
    [day, setDay] = useState(dayKey),
    [ready, setReady] = useState(false),
    [me, setMe] = useState(null),
    [theme, setTheme] = useState(localStorage.theme || 'system'),
    [rule, setRule] = useState(null),
    [message, setMessage] = useState(''),
    [version, refresh] = useState(0)
  const bump = () => refresh((v) => v + 1)
  const notify = useCallback((s) => setMessage(s), [])
  const clear = useCallback(async () => {
    await keep(null)
    setMe(null)
    setRule(null)
    localStorage.removeItem('pushEnabled')
    localStorage.removeItem('deviceToken')
    bump()
  }, [])
  useEffect(() => {
    const change = () => {
      setRoute(route())
      setRule(null)
      window.scrollTo(0, 0)
    }
    const expired = () => {
      clear().catch((e) => notify(e.message))
      notify('Deine Sitzung ist abgelaufen.')
    }
    window.addEventListener('hashchange', change)
    window.addEventListener('expired', expired)
    listenPush((game) => {
      location.hash = href('spiel', game)
    })
    if (native)
      NativeApp.addListener('backButton', ({ canGoBack }) => {
        if (canGoBack) history.back()
        else NativeApp.minimizeApp()
      })
    ;(async () => {
      try {
        if (await restore()) setMe(await api('/me'))
      } catch (e) {
        notify(e.message)
      } finally {
        setReady(true)
      }
    })()
    return () => {
      window.removeEventListener('hashchange', change)
      window.removeEventListener('expired', expired)
    }
  }, [])
  useEffect(() => {
    if (!ready || me || !native) return
    const retry = async () => {
      try {
        if (await restore()) setMe(await api('/me'))
      } catch {}
    }
    window.addEventListener('online', retry)
    return () => window.removeEventListener('online', retry)
  }, [me, ready])
  useEffect(() => {
    if (me) {
      setTheme(me.theme)
      localStorage.theme = me.theme
    }
  }, [me])
  useEffect(() => {
    if (me && native && localStorage.pushEnabled === '1')
      connectPush(true).catch((e) => notify(e.message))
  }, [me?.email])
  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])
  useEffect(() => {
    if (message) {
      const t = setTimeout(() => setMessage(''), 6500)
      return () => clearTimeout(t)
    }
  }, [message])
  const dayQuery = '?zone=' + encodeURIComponent(zone)
  const isHome = ![
    'spiele',
    'wettbewerbe',
    'liga',
    'spiel',
    'favoriten',
    'profil',
  ].includes(page)
  const path = isHome
    ? '/home' + dayQuery
    : page === 'spiele'
      ? '/games' + dayQuery + '&date=' + day
      : page === 'liga'
        ? '/competitions/' + encodeURIComponent(id)
        : page === 'spiel'
          ? '/games/' + encodeURIComponent(id)
          : null
  const catalog = useData(ready ? '/competitions' : null, 300000, version),
    leagues = catalog.data || []
  const result = useData(
      ready ? path : null,
      page === 'spiel' ? 15000 : 60000,
      version,
    ),
    d = result.data
  async function session(r) {
    await keep(r.token)
    const { token, ...profile } = r
    setMe(profile)
    bump()
  }
  async function mutate(path, method, data) {
    if (!me) {
      location.hash = '/profil'
      notify('Melde dich an, um deine Auswahl zu speichern.')
      return false
    }
    try {
      const profile = await api(path, method, data)
      setMe(profile)
      bump()
      return true
    } catch (e) {
      notify(e.message)
      return false
    }
  }
  const props = {
    me,
    mutate,
    onRules: (r) => {
      if (me) setRule(r)
      else {
        location.hash = '/profil'
        notify('Melde dich für Spielmitteilungen an.')
      }
    },
  }
  const chosen =
    page === 'liga'
      ? 'wettbewerbe'
      : page === 'spiel'
        ? 'spiele'
        : isHome
          ? 'übersicht'
          : page
  const error = result.error || catalog.error
  const waiting = (path && !d) || (page === 'wettbewerbe' && !catalog.data)
  return (
    <>
      <div className="top">
        <div className="topin">
          <a className="brand" href="#/übersicht" aria-label="OKHockey · Übersicht">
            <span className="brand-symbol" aria-hidden="true">
              <img src="/brand.png" alt="" />
            </span>
            <span className="brand-wordmark" aria-hidden="true">
              <img src="/brand.png" alt="" />
            </span>
          </a>
          <span className="sport">Rollhockey</span>
        </div>
      </div>
      <main key={page + '/' + (id || '')}>
        {error && (
          <div className="notice" role="alert">
            {error}{' '}
            <button onClick={bump}>
              <RefreshCw size={14} />
              Erneut versuchen
            </button>
          </div>
        )}
        {page === 'spiele' && (
          <>
            <Heading title="Spiele" meta="Spielkalender" />
            <Calendar day={day} select={setDay} />
          </>
        )}
        {waiting && !error && (
          <p role="status" className="empty loading">
            Daten werden geladen …
          </p>
        )}
        {isHome && d && <Home data={d} leagues={leagues} />}
        {page === 'spiele' && d && (
          <Section
            title={fmt(day + 'T12:00:00', {
              weekday: 'long',
              day: 'numeric',
              month: 'long',
            })}
          >
            <MatchList
              matches={d}
              empty="Für diesen Tag sind keine Spiele gemeldet."
            />
          </Section>
        )}
        {page === 'wettbewerbe' && catalog.data && (
          <LeagueBrowser leagues={leagues} />
        )}
        {page === 'liga' && d && <League data={d} {...props} />}
        {page === 'spiel' && d && <Game data={d} {...props} />}
        {page === 'favoriten' && ready && <Favorites {...props} />}
        {page === 'profil' && ready && (
          <Profile
            {...props}
            onSession={session}
            onExit={clear}
            theme={theme}
            changeTheme={async (t) => {
              if (me && !(await mutate('/me/theme', 'PUT', { theme: t })))
                return
              setTheme(t)
              localStorage.theme = t
            }}
            notify={notify}
          />
        )}
        {isHome && d && (
          <p className="stamp">
            {d.updated
              ? 'Letzter Quellenabruf ' +
                fmt(d.updated, { dateStyle: 'short', timeStyle: 'short' })
              : 'Erster Datenimport steht aus.'}
            {d.errors ? ' · Einzelne Quellen verzögert' : ''}
          </p>
        )}
        {isHome &&
          import.meta.env.VITE_SPONSOR_NAME &&
          /^https:\/\//.test(import.meta.env.VITE_SPONSOR_URL || '') && (
            <a
              className="source"
              href={import.meta.env.VITE_SPONSOR_URL}
              target="_blank"
              rel="sponsored noreferrer"
            >
              Anzeige · {import.meta.env.VITE_SPONSOR_NAME}
            </a>
          )}
      </main>
      <nav aria-label="Hauptnavigation">
        {tabs.map(([key, name, Icon]) => (
          <a
            href={href(key)}
            key={key}
            aria-current={chosen === key ? 'page' : undefined}
          >
            <Icon size={21} strokeWidth={chosen === key ? 2.5 : 1.7} />
            <span>{name}</span>
          </a>
        ))}
      </nav>
      {message && (
        <div role="status" className="toast">
          {message}
        </div>
      )}
      {rule && me && (
        <Rules rule={rule} me={me} save={mutate} close={() => setRule(null)} />
      )}
    </>
  )
}
createRoot(document.getElementById('root')).render(
  NeedsServer() ? <Connection /> : <App />,
)
