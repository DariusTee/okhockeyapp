import { Capacitor } from '@capacitor/core'
import { SecureStoragePlugin } from 'capacitor-secure-storage-plugin'
import { PushNotifications } from '@capacitor/push-notifications'
export const native = Capacitor.isNativePlatform()
const base = (
  import.meta.env.VITE_API_URL ||
  (native ? localStorage.serverOrigin : '') ||
  ''
).replace(/\/$/, '')
let token = null
export async function restore() {
  if (native) {
    try {
      token = (await SecureStoragePlugin.get({ key: 'session' })).value
    } catch {
      token = null
    }
  } else token = sessionStorage.getItem('session')
  return Boolean(token)
}
export async function keep(value) {
  if (native) {
    if (value) await SecureStoragePlugin.set({ key: 'session', value })
    else if (token) await SecureStoragePlugin.remove({ key: 'session' })
  } else if (value) sessionStorage.setItem('session', value)
  else sessionStorage.removeItem('session')
  token = value
}
export async function api(path, method = 'GET', data) {
  if (native && !base.startsWith('https://'))
    throw Error('Die HTTPS-Adresse des Datenservers fehlt im App-Build.')
  let res
  try {
    res = await fetch(base + '/v1' + path, {
      method,
      headers: {
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
        ...(data ? { 'Content-Type': 'application/json' } : {}),
      },
      body: data ? JSON.stringify(data) : undefined,
      signal: AbortSignal.timeout(15000),
    })
  } catch {
    throw Error('Der Datenserver ist nicht erreichbar. Prüfe deine Verbindung.')
  }
  const json = await res.json().catch(() => {
    throw Error('Ungültige Serverantwort.')
  })
  if (!res.ok) {
    if (res.status === 401 && token && !path.startsWith('/auth/'))
      window.dispatchEvent(new Event('expired'))
    throw Error(json.error)
  }
  return json
}
let listeners = false,
  pending = null
export async function connectPush(quiet = false) {
  if (!native)
    throw Error('Push-Mitteilungen sind in der Android- und iOS-App verfügbar.')
  if (!listeners) {
    await PushNotifications.addListener('registration', async ({ value }) => {
      try {
        await api('/me/device', 'PUT', {
          token: value,
          platform: Capacitor.getPlatform(),
        })
        localStorage.setItem('pushEnabled', '1')
        pending?.resolve()
      } catch (e) {
        pending?.reject(e)
      }
    })
    await PushNotifications.addListener('registrationError', () =>
      pending?.reject(
        Error('Das Gerät konnte nicht für Push registriert werden.'),
      ),
    )
    listeners = true
  }
  let permission = await PushNotifications.checkPermissions()
  if (permission.receive !== 'granted' && !quiet)
    permission = await PushNotifications.requestPermissions()
  if (permission.receive !== 'granted')
    throw Error('Die Mitteilungen sind in den Geräteeinstellungen deaktiviert.')
  if (Capacitor.getPlatform() === 'android')
    await PushNotifications.createChannel({
      id: 'matches',
      name: 'Spiele',
      importance: 4,
    })
  if (pending) return pending.promise
  let timer
  const promise = new Promise((resolve, reject) => {
    pending = { resolve, reject }
    timer = setTimeout(
      () => reject(Error('Zeitüberschreitung bei der Push-Anmeldung.')),
      20000,
    )
  })
  pending.promise = promise
  PushNotifications.register().catch((e) => pending?.reject(e))
  try {
    await promise
  } finally {
    clearTimeout(timer)
    pending = null
  }
}
export function listenPush(openGame) {
  if (native)
    return PushNotifications.addListener(
      'pushNotificationActionPerformed',
      (event) => {
        const id = event.notification.data?.game
        if (typeof id === 'string') openGame(id)
      },
    )
}
