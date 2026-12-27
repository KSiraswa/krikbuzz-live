import { useEffect, useState } from 'react'
import { Bell } from 'lucide-react'

function decodeKey(base64url) {
  const padded = base64url.replaceAll('-', '+').replaceAll('_', '/').padEnd(Math.ceil(base64url.length / 4) * 4, '=')
  return Uint8Array.from(atob(padded), c => c.charCodeAt(0))
}

export default function WicketAlerts({ matchId, request }) {
  const [settings, setSettings] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const path = 'matches/' + matchId + '/alerts'
  useEffect(() => {
    if (!('PushManager' in window && 'serviceWorker' in navigator && 'Notification' in window)) return
    const controller = new AbortController()
    request(path, { signal: controller.signal }).then(setSettings).catch(() => {})
    return () => controller.abort()
  }, [request, path])

  if (!settings?.publicKey) return null

  async function toggle() {
    setError('')
    setBusy(true)
    try {
      const enabled = !settings.active
      let subscription
      if (enabled) {
        if (await Notification.requestPermission() !== 'granted') {
          setError('Allow notifications in your browser to receive wicket alerts.')
          return
        }
        const worker = (await navigator.serviceWorker.getRegistration()) || await navigator.serviceWorker.ready
        if (!worker?.active) throw new Error()
        subscription = await worker.pushManager.subscribe({
          userVisibleOnly: true, applicationServerKey: decodeKey(settings.publicKey),
        })
      }
      setSettings(await request(path, { method: 'POST', body: JSON.stringify({ enabled, subscription }) }))
    } catch { setError('Could not change wicket alerts. Check your connection and browser permissions.') }
    finally { setBusy(false) }
  }

  return <div className="wicket-alerts">
    <button className="green-btn" type="button" aria-pressed={settings.active} disabled={busy} onClick={toggle}>
      <Bell aria-hidden="true" /> {settings.active ? 'Stop wicket alerts' : 'Get wicket alerts'}
    </button>
    <small>One match at a time, until logout or session expiry.</small>
    {error && <p role="alert">{error}</p>}
  </div>
}
