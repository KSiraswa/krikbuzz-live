import { useEffect, useState } from 'react'
import { getToken } from './auth'

export default function useMatchFeed(matchId, sync) {
  const [connected, setConnected] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    let socket, retry, subscribed = false
    function connect() {
      const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
      socket = new WebSocket(protocol + '//' + location.host + '/api/live')
      socket.onopen = () => socket.send(JSON.stringify({ matchId, token: getToken() }))
      socket.onmessage = event => {
        if (signal.aborted) return
        const data = JSON.parse(event.data)
        if (matchId !== 'all' && data.matchId !== matchId) return
        if (data.type === 'SUBSCRIBED') {
          subscribed = true
          setConnected(true)
        }
        sync(signal)
      }
      socket.onclose = () => {
        if (signal.aborted) return
        subscribed = false
        setConnected(false)
        retry = setTimeout(connect, 3500)
      }
    }
    connect()
    queueMicrotask(() => { if (!signal.aborted) sync(signal) })
    const fallback = setInterval(() => { if (!subscribed) sync(signal) }, 6000)
    const reconcile = setInterval(() => { if (subscribed) sync(signal) }, 30000)
    const focus = () => sync(signal)
    window.addEventListener('focus', focus)
    return () => {
      controller.abort()
      clearTimeout(retry)
      clearInterval(fallback)
      clearInterval(reconcile)
      window.removeEventListener('focus', focus)
      socket.close()
    }
  }, [matchId, sync])
  return connected
}
