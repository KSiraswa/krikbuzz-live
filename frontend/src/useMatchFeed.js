import { useEffect, useState } from 'react'
import { getToken } from './auth'

export default function useMatchFeed(matchId, sync, onChat) {
  const [connected, setConnected] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    let socket, retry, subscribed = false, cursor = null
    function connect() {
      const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
      const path = matchId === 'all' ? '/api/live' : '/ws?matchId=' + encodeURIComponent(matchId) +
        (cursor === null ? '' : '&since=' + cursor)
      socket = new WebSocket(protocol + '//' + location.host + path)
      socket.onopen = () => socket.send(JSON.stringify({ matchId, token: getToken() }))
      socket.onmessage = event => {
        if (signal.aborted) return
        const data = JSON.parse(event.data)
        if (matchId !== 'all' && data.matchId !== matchId) return
        if (data.type === 'chat') {
          onChat?.(data.message)
          return
        }
        if (data.type === 'ball') {
          if (cursor !== null && data.seq <= cursor) return
          cursor = data.seq
          if (!subscribed || matchId !== 'demo') return
        }
        if (data.type === 'SUBSCRIBED') {
          cursor = data.seq ?? null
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
  }, [matchId, sync, onChat])
  return connected
}
