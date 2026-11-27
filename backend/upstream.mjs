import { setTimeout as sleep } from 'node:timers/promises'

// One paced queue per federation host, shared by all competitions and reports.
export function sourceClient({
  perMinute = 90,
  request = fetch,
  now = Date.now,
  wait = sleep,
} = {}) {
  if (!Number.isSafeInteger(perMinute) || perMinute < 1)
    throw Error('Ungültiges Quellenlimit')
  const hosts = new Map()
  async function read(url) {
    const host = new URL(url).host
    let h = hosts.get(host)
    if (!h) {
      h = { next: 0, requests: 0, errors: 0, deferred: 0, blockedUntil: 0 }
      hosts.set(host, h)
    }
    if (h.blockedUntil > now()) {
      h.deferred++
      throw Error('Quelle in Wartezeit')
    }
    const start = Math.max(h.next, now())
    if (start - now() > 20000) {
      h.deferred++
      throw Error('Quellenbudget ausgeschöpft')
    }
    h.next = start + Math.ceil(60000 / perMinute)
    if (start > now()) await wait(start - now())
    if (h.blockedUntil > now()) {
      h.deferred++
      throw Error('Quelle in Wartezeit')
    }
    h.requests++
    try {
      const res = await request(url, {
        signal: AbortSignal.timeout(10000),
        headers: { 'User-Agent': 'OKHockey/1.0 (sport results)' },
      })
      if (!res.ok) {
        if ([429, 503].includes(res.status)) {
          const retry = res.headers.get('retry-after')
          const delay =
            retry && /^\d+$/.test(retry)
              ? Number(retry) * 1000
              : Date.parse(retry) - now()
          h.blockedUntil = Math.max(
            h.blockedUntil,
            Math.min(
              8640000000000000,
              now() + Math.max(1000, Number.isFinite(delay) ? delay : 60000),
            ),
          )
        }
        await res.body?.cancel()
        throw Error('Quelle meldet HTTP ' + res.status)
      }
      const chunks = []
      let size = 0
      for await (const chunk of res.body) {
        size += chunk.length
        if (size > 8_000_000) throw Error('Quellantwort zu groß')
        chunks.push(chunk)
      }
      return Buffer.concat(chunks).toString('utf8')
    } catch (e) {
      h.errors++
      throw e
    }
  }
  return {
    read,
    stats: () =>
      Object.fromEntries([...hosts].map(([k, { next, ...v }]) => [k, v])),
  }
}
const client = sourceClient({
  perMinute: Number(process.env.SOURCE_REQUESTS_PER_MINUTE || 90),
})
export const fetchText = client.read,
  sourceStats = client.stats
