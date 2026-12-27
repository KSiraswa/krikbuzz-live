import { forgetCard } from './offline'

const sessionKey = 'krikbuzz.session'

export function getToken() {
  return sessionStorage.getItem(sessionKey)
}

export function saveToken(token) {
  forgetCard()
  if (token) sessionStorage.setItem(sessionKey, token)
  else sessionStorage.removeItem(sessionKey)
}

export async function authRequest(path, { body, token, signal } = {}) {
  const response = await fetch('/api/auth/' + path, {
    method: body || path === 'logout' ? 'POST' : 'GET',
    headers: {
      ...(body && { 'Content-Type': 'application/json' }),
      ...(token && { Authorization: 'Bearer ' + token }),
    },
    body: body && JSON.stringify(body),
    cache: 'no-store',
    signal: signal || AbortSignal.timeout(30000),
  })
  const data = response.status === 204 ? null : await response.json().catch(() => null)
  if (!response.ok || (response.status !== 204 && !data?.user)) {
    const error = new Error('Authentication request failed')
    error.status = response.status
    error.reason = data?.error
    throw error
  }
  return data
}
