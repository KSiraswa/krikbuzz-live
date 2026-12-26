import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Activity, ArrowLeft, Radio, Undo2 } from 'lucide-react'
import { getToken, saveToken } from './auth'
import ScoringControls from './ScoringControls'
import './live.css'

const overs = balls => Math.floor(balls / 6) + '.' + balls % 6
const rate = (runs, balls) => balls ? (runs * 6 / balls).toFixed(2) : '0.00'
const statusText = { LIVE: 'Live', BREAK: 'Innings break', FINISHED: 'Result' }
const extras = { NONE: '', WIDE: 'wd', NO_BALL: 'nb', BYE: 'b', LEG_BYE: 'lb', NO_BALL_BYE: 'nb+b', NO_BALL_LEG_BYE: 'nb+lb' }

function useScore(matchId, request) {
  const [score, setScore] = useState(null)
  const [connected, setConnected] = useState(false)
  const [offline, setOffline] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const navigate = useNavigate()
  const path = 'matches/' + matchId + '/score'
  const accept = useCallback(data => {
    setScore(current => !current || data.version > current.version ? data : current)
    setOffline(false)
  }, [])
  const expire = useCallback(() => {
    saveToken(null)
    navigate('/login', { replace: true })
  }, [navigate])
  const sync = useCallback(async signal => {
    try {
      const data = await request(path, { signal })
      if (!signal?.aborted) accept(data)
    } catch (err) {
      if (signal?.aborted) return
      if (err.status === 401) expire()
      else setOffline(true)
    }
  }, [accept, expire, path, request])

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
        if (data.matchId !== matchId) return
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

  async function send(action) {
    if (!score || busy) return
    setBusy(true)
    setError('')
    try {
      accept(await request(path, { method: 'POST', body: JSON.stringify({ version: score.version, ...action }) }))
    } catch (err) {
      if (err.status === 401) expire()
      else {
        setError(err.status ? err.message : 'Save unconfirmed. Check the latest score before retrying.')
        await sync()
      }
    } finally {
      setBusy(false)
    }
  }
  return { score, connected, offline, busy, error, send }
}

function Batters({ row, name }) {
  return <section className="score-box">
    <h2>At the crease</h2>
    <table>
      <thead><tr><th>Batter</th><th>R</th><th>B</th><th>4s</th><th>6s</th></tr></thead>
      <tbody>
        {[row.strikerId, row.nonStrikerId].map((id, index) => {
          const stats = row.batters[id]
          return <tr key={index}>
            <th>{id ? name(id) : 'Next batter'} {index === 0 && id && <span title="On strike">*</span>}</th>
            <td>{stats?.runs ?? '–'}</td><td>{stats?.balls ?? '–'}</td>
            <td>{stats?.fours ?? '–'}</td><td>{stats?.sixes ?? '–'}</td>
          </tr>
        })}
      </tbody>
    </table>
    <div className="bowler-line">
      <span>Bowler</span>
      <strong>{row.bowlerId ? name(row.bowlerId) : 'Over complete'}</strong>
      {row.bowlerId && <span>{row.bowlers[row.bowlerId]?.wickets ?? 0} / {row.bowlers[row.bowlerId]?.runs ?? 0}
        {' '}({overs(row.bowlers[row.bowlerId]?.balls ?? 0)})</span>}
    </div>
  </section>
}

function Board({ state }) {
  const row = state.innings.at(-1)
  const team = id => state.teams.find(t => t.id === id)
  const members = state.teams.flatMap(t => t.players)
  const name = id => members.find(p => p.id === id)?.name
  const remaining = state.overLimit ? state.overLimit * 6 - row.balls : null
  const needed = row.target - row.runs
  const totalExtras = Object.values(row.extras).reduce((sum, n) => sum + n, 0)
  return <div className="score-column">
    <section className="score-hero" aria-live="polite">
      <div className="score-kicker"><span><Radio /> {statusText[state.status]}</span> Innings {row.number} · {state.format}</div>
      <h2>{team(row.battingTeamId).name}</h2>
      <div className="score-total">
        <b>{row.runs}/{row.wickets}</b>
        <span>{overs(row.balls)}{state.overLimit ? ' / ' + state.overLimit : ''} ov</span>
      </div>
      <div className="score-stats">
        <span>Run rate <b>{rate(row.runs, row.balls)}</b></span>
        {row.target && <span>Target <b>{row.target}</b></span>}
        {row.target && remaining > 0 && needed > 0 && <span>Required <b>{rate(needed, remaining)}</b></span>}
        {row.freeHit && state.status === 'LIVE' && <strong>Free hit</strong>}
      </div>
      {state.result ? <p>{state.result}</p>
        : state.status === 'BREAK' ? <p>{row.end} · Innings break</p>
          : row.target ? <p>Need {needed} more {remaining !== null && 'from ' + remaining + ' balls'}</p>
            : <p>{team(row.bowlingTeamId).name} bowling</p>}
    </section>
    <section className="score-box">
      <h2>Recent deliveries</h2>
      <div className="deliveries">
        {!row.recent.length && <p>Waiting for the first ball.</p>}
        {row.recent.map((ball, i) => (
          <span key={i} className={'delivery' + (ball.wicket ? ' fall' : ball.total >= 4 ? ' boundary' : '')}
            title={name(ball.bowlerId) + ' to ' + name(ball.strikerId) + (ball.wicket ? ' · ' + ball.wicket : '')}>
            {i > 0 && ball.over !== row.recent[i - 1].over && <i />}
            <b>{ball.wicket && !ball.total ? 'W' : ball.total + extras[ball.extra] + (ball.wicket ? '+W' : '')}</b>
          </span>
        ))}
      </div>
      <p>Extras {totalExtras} · {row.extras.wides} wd, {row.extras.noBalls} nb, {row.extras.byes} b, {row.extras.legByes} lb</p>
    </section>
    {state.status === 'LIVE' && <Batters row={row} name={name} />}
    {state.innings.length > 1 && <section className="score-box">
      <h2>Earlier innings</h2>
      {state.innings.slice(0, -1).map(inn => <div key={inn.number} className="innings-total">
        <span>{inn.number}. {team(inn.battingTeamId).name}</span>
        <b>{inn.runs}/{inn.wickets} ({overs(inn.balls)} ov)</b>
      </div>)}
    </section>}
  </div>
}

export default function LiveScore({ match, admin, request }) {
  const { score, connected, offline, busy, error, send } = useScore(match.id, request)
  const state = score?.state
  const startable = match.setup.stage === 'READY'
  return <div className="scoreboard">
    <div className="score-nav">
      <Link to="/matches"><ArrowLeft /> Matches</Link>
      <span className={connected && !offline ? 'online' : ''}><Activity />
        {offline ? 'Retrying' : connected ? 'Connected' : 'Reconnecting'}</span>
    </div>
    <h1>{match.homeTeam.name} <small>vs</small> {match.awayTeam.name}</h1>
    <p>{match.venue} · {new Date(match.startsAt).toLocaleString()}</p>
    {offline && <p role="alert">Updates interrupted. Showing the last confirmed score.</p>}
    {!score && !offline && <p role="status">Loading score…</p>}
    {score && !state && <section className="score-box start-score">
      <h2>{startable ? 'Ready for the first ball' : 'Scoring has not started'}</h2>
      {admin && startable ? <>
        <p>Starting the match locks this fixture and both playing XIs.</p>
        <button className="green-btn" disabled={busy || offline}
          onClick={() => send({ type: 'START', setupVersion: match.setup.version })}>Start match</button>
      </> : <p>Scores will appear here when the scorer starts play.</p>}
      {admin && <Link to={'/admin/matches/' + match.id}>Review setup</Link>}
      {error && <p role="alert">{error}</p>}
    </section>}
    {state && <div className={'score-grid' + (admin ? ' with-controls' : '')}>
      <Board state={state} />
      {admin && <aside className="score-box scoring-pad">
        <fieldset disabled={busy || offline}>
          <ScoringControls key={score.version} state={state} send={send} />
          {state.undoVersion && <button className="undo-score" onClick={() => {
            if (window.confirm('Undo the last delivery or match ending and any subsequent player selections?')) send({ type: 'UNDO' })
          }}><Undo2 /> Undo last action</button>}
        </fieldset>
        {busy && <p role="status">Saving…</p>}
        {error && <p role="alert">{error}</p>}
      </aside>}
    </div>}
  </div>
}
