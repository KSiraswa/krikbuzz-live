const key = 'krikbuzz.scorecard'

function normalizeCardState(state) {
  const { teams, status, result, innings = [] } = state
  const rows = innings.map(row => ({
    ...row,
    battingOrder: row.battingOrder ?? Object.keys(row.batters || {}),
    bowlingOrder: row.bowlingOrder ?? Object.keys(row.bowlers || {}),
    falls: row.falls ?? [],
    deliveries: [],
    recent: [],
  }))
  return { teams, status, result, innings: rows }
}

// Tab-local projection. Omit chat, credentials, the full event log and admin fields.
export function rememberCard(matchId, state, detailed = true, version = 0) {
  try {
    const existing = JSON.parse(sessionStorage.getItem(key) || 'null')
    if (!detailed && existing?.matchId === matchId && existing.detailed && existing.version >= version) return
    const nextState = normalizeCardState(state)
    const cards = { ...(existing?.cards || {}), [matchId]: { matchId, saved: Date.now(), version, detailed, state: nextState } }
    sessionStorage.setItem(key, JSON.stringify({
      matchId, saved: Date.now(), version, detailed, state: nextState, cards,
    }))
  } catch { /* Storage may be unavailable in private mode. */ }
}

export function forgetCard() {
  sessionStorage.removeItem(key)
}

export function offlineCard(token, path) {
  try {
    const raw = JSON.parse(sessionStorage.getItem(key))
    const match = /^\/matches\/([^/]+)\/(?:scorecard|live)$/.exec(path)
    if (!raw || !match) return null
    const matchId = decodeURIComponent(match[1])
    const card = raw.cards?.[matchId] || (raw.matchId === matchId ? raw : null)
    if (!card) return null
    // This is only a local expiry check. Online requests always require server verification.
    const payload = token.split('.')[1].replaceAll('-', '+').replaceAll('_', '/')
    return JSON.parse(atob(payload)).exp * 1000 > Date.now() ? card : null
  } catch { return null }
}
