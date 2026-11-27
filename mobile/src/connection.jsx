import React, { useState } from 'react'
import { native } from './api'
export function NeedsServer() {
  return native && !import.meta.env.VITE_API_URL && !localStorage.serverOrigin
}
export function Connection() {
  const [message, set] = useState('')
  return (
    <main>
      <img width="56" src="/brand.png" alt="OKHockey" />
      <header className="pagehead">
        <h1>Server verbinden</h1>
      </header>
      <form
        className="panel"
        onSubmit={async (e) => {
          e.preventDefault()
          try {
            const url = new URL(new FormData(e.currentTarget).get('server'))
            if (
              url.protocol !== 'https:' ||
              url.username ||
              url.password ||
              url.pathname !== '/' ||
              url.search ||
              url.hash
            )
              throw Error()
            const res = await fetch(url.origin + '/health', {
              signal: AbortSignal.timeout(10000),
            })
            if (!(await res.json()).ok) throw Error()
            localStorage.serverOrigin = url.origin
            location.reload()
          } catch {
            set(
              'Unter dieser HTTPS-Adresse ist kein OKHockey-Server erreichbar.',
            )
          }
        }}
      >
        <label>
          Adresse deines OKHockey-Servers
          <input type="url" name="server" required autoCapitalize="none" />
        </label>
        <button className="primary">Verbinden</button>
        {message && <p role="status">{message}</p>}
      </form>
    </main>
  )
}
