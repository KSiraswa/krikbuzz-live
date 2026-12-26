import { useState } from 'react'

const extraNames = {
  NONE: 'None', WIDE: 'Wide', NO_BALL: 'No-ball', BYE: 'Bye', LEG_BYE: 'Leg bye',
  NO_BALL_BYE: 'No-ball + bye', NO_BALL_LEG_BYE: 'No-ball + leg bye',
}
const wicketNames = {
  BOWLED: 'Bowled', CAUGHT: 'Caught', LBW: 'LBW', STUMPED: 'Stumped',
  HIT_WICKET: 'Hit wicket', RUN_OUT: 'Run out',
}

function PickPlayer({ label, players, value, onChange, exclude }) {
  return <label>{label}
    <select required value={value} onChange={e => onChange(e.target.value)}>
      <option value="" disabled>Choose a player</option>
      {players.map(p => <option value={p.id} key={p.id} disabled={p.id === exclude}>{p.name}</option>)}
    </select>
  </label>
}

function ChangePlayer({ row, batting, fielding, limit, send }) {
  const [id, setId] = useState('')
  const batter = !row.strikerId || !row.nonStrikerId
  const players = batter ? batting.players.filter(p => !row.batters[p.id])
    : fielding.players.filter(p => row.lastBowlerId !== p.id && (!limit || (row.bowlers[p.id]?.balls ?? 0) < 6 * limit / 5))
  return <form onSubmit={event => {
    event.preventDefault()
    send({ type: batter ? 'BATTER' : 'BOWLER', playerId: id })
  }}>
    <h2>{batter ? 'Wicket' : 'Over complete'}</h2>
    <PickPlayer label={batter ? 'Next batter' : 'Next bowler'} players={players} value={id} onChange={setId} />
    <button className="green-btn">Confirm {batter ? 'batter' : 'bowler'}</button>
  </form>
}

function NextInnings({ state, batting, fielding, send }) {
  const [followOn, setFollowOn] = useState(false)
  const [strikerId, setStriker] = useState('')
  const [nonStrikerId, setPartner] = useState('')
  const [bowlerId, setBowler] = useState('')
  const [next, other] = followOn ? [batting, fielding] : [fielding, batting]
  return <form onSubmit={event => {
    event.preventDefault()
    send({ type: 'NEXT_INNINGS', strikerId, nonStrikerId, bowlerId, followOn })
  }}>
    <h2>Innings {state.innings.length + 1}</h2>
    {state.followOnAvailable && <label className="check-option">
      <input type="checkbox" checked={followOn} onChange={e => {
        setFollowOn(e.target.checked)
        setStriker('')
        setPartner('')
        setBowler('')
      }} />Enforce follow-on
    </label>}
    <p>{next.name} batting · {other.name} bowling</p>
    <PickPlayer label="Striker" players={next.players} value={strikerId} onChange={setStriker} exclude={nonStrikerId} />
    <PickPlayer label="Non-striker" players={next.players} value={nonStrikerId} onChange={setPartner} exclude={strikerId} />
    <PickPlayer label="Opening bowler" players={other.players} value={bowlerId} onChange={setBowler} />
    <button className="green-btn">Start next innings</button>
  </form>
}

function Details({ batting, row, send, mode, cancel }) {
  const [extra, setExtra] = useState(mode === 'extra' ? 'WIDE' : 'NONE')
  const [wicket, setWicket] = useState(mode === 'wicket' ? (row.freeHit ? 'RUN_OUT' : 'BOWLED') : '')
  const [dismissed, setDismissed] = useState(row.strikerId)
  const [runs, setRuns] = useState(0)
  const [crossed, setCrossed] = useState(false)
  const allowed = Object.keys(wicketNames).filter(key => {
    if (key === 'RUN_OUT') return true
    if (row.freeHit || extra.startsWith('NO_BALL') || extra.endsWith('BYE')) return false
    return extra !== 'WIDE' || ['HIT_WICKET', 'STUMPED'].includes(key)
  })
  const runOut = wicket === 'RUN_OUT'
  const scored = wicket && !runOut ? 0 : runs
  const penalty = extra === 'WIDE' || extra.startsWith('NO_BALL') ? 1 : 0
  return <form onSubmit={event => {
    event.preventDefault()
    send({ type: 'BALL', extra, runs: scored, wicket: wicket || null,
      dismissedId: runOut ? dismissed : null, crossed: runOut && crossed })
  }}>
    <h2>Delivery details</h2>
    <label>Extra
      <select value={extra} onChange={e => {
        const value = e.target.value
        setExtra(value)
        setRuns(value.endsWith('BYE') ? 1 : 0)
        if (wicket && (value.startsWith('NO_BALL') || value.endsWith('BYE') ||
          (value === 'WIDE' && !['HIT_WICKET', 'STUMPED'].includes(wicket)))) setWicket('RUN_OUT')
      }}>
        {Object.entries(extraNames).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
      </select>
    </label>
    <label>Dismissal
      <select value={wicket} onChange={e => setWicket(e.target.value)}>
        <option value="">None</option>
        {allowed.map(key => <option key={key} value={key}>{wicketNames[key]}</option>)}
      </select>
    </label>
    {runOut && <>
      <PickPlayer label="Dismissed batter" players={batting.players.filter(p => [row.strikerId, row.nonStrikerId].includes(p.id))}
        value={dismissed} onChange={setDismissed} />
      <label className="check-option"><input type="checkbox" checked={crossed}
        onChange={e => setCrossed(e.target.checked)} />Crossed on the unfinished run</label>
    </>}
    {(!wicket || runOut) && <label>{extra.endsWith('BYE') ? 'Byes' : extra === 'WIDE' ? 'Additional runs' : 'Runs off the bat'}
      <select value={runs} onChange={e => setRuns(Number(e.target.value))}>
        {[0, 1, 2, 3, 4, 5, 6].map(n => <option key={n} disabled={n === 0 && extra.endsWith('BYE')}>{n}</option>)}
      </select>
    </label>}
    {penalty === 1 && <p>Includes one automatic penalty run. This ball won’t count toward the over.</p>}
    <button className="green-btn">Record {scored + penalty} {scored + penalty === 1 ? 'run' : 'runs'}{wicket ? ' + wicket' : ''}</button>
    <button className="quiet-action" type="button" onClick={cancel}>Cancel</button>
  </form>
}

export default function ScoringControls({ state, send }) {
  const [mode, setMode] = useState('')
  const row = state.innings.at(-1)
  const batting = state.teams.find(t => t.id === row.battingTeamId)
  const fielding = state.teams.find(t => t.id === row.bowlingTeamId)
  const needPlayer = !row.strikerId || !row.nonStrikerId || !row.bowlerId
  function end(type, message) {
    if (window.confirm(message)) send({ type })
  }
  if (state.status === 'FINISHED') return <><h2>Match complete</h2><p>{state.result}</p></>
  return <>
    {state.status === 'BREAK' ? <NextInnings {...{ state, batting, fielding, send }} />
      : needPlayer ? <ChangePlayer {...{ row, batting, fielding, send }} limit={state.overLimit} />
        : mode ? <Details {...{ batting, row, send, mode }} cancel={() => setMode('')} /> : <>
          <h2>Record delivery</h2>
          <p>{batting.players.find(p => p.id === row.strikerId)?.name} on strike</p>
          <div className="run-pad">
            {[0, 1, 2, 3, 4, 5, 6].map(runs => <button key={runs} className={runs === 4 || runs === 6 ? 'boundary' : ''}
              onClick={() => send({ type: 'BALL', runs })}>{runs}</button>)}
            <button className="extra-btn" onClick={() => setMode('extra')}>Extras</button>
          </div>
          <button className="wicket-btn" onClick={() => setMode('wicket')}>Wicket</button>
        </>}
    <details className="match-options">
      <summary>Match options</summary>
      {state.format === 'TEST' && <>
        {state.status === 'LIVE' && <button onClick={() => end('DECLARE', 'Declare this innings closed?')}>Declare innings</button>}
        <button onClick={() => end('DRAW', 'End this Test as a draw?')}>End as draw</button>
      </>}
      <button onClick={() => end('ABANDON', 'Abandon the match and record no result?')}>Abandon match</button>
    </details>
  </>
}
