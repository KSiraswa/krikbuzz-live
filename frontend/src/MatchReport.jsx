import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import MatchAssistant from './MatchAssistant'
import './report.css'

const overs = balls => Math.floor(balls / 6) + '.' + balls % 6
const ratio = (n, d) => d ? (n / d).toFixed(2) : '–'

function BattingTable({ row, team, name, finished }) {
  const remaining = team.players.filter(p => !row.batters[p.id])
  const { wides, noBalls, byes, legByes } = row.extras
  return <section className="report-block">
    <h2>Batting</h2>
    <div className="stats-scroll" tabIndex="0" aria-label="Batting figures">
      <table>
        <thead><tr><th>Batter</th><th>R</th><th>B</th><th>4s</th><th>6s</th><th>SR</th></tr></thead>
        <tbody>
          {row.battingOrder.map(id => {
            const b = row.batters[id]
            return <tr key={id}>
              <th scope="row">{name(id)}{id === row.strikerId && !finished && ' *'}
                <small>{b.dismissal || 'not out'}</small>
              </th>
              <td><b>{b.runs}</b></td><td>{b.balls}</td><td>{b.fours}</td>
              <td>{b.sixes}</td><td>{ratio(b.runs * 100, b.balls)}</td>
            </tr>
          })}
        </tbody>
      </table>
    </div>
    <div className="report-total">
      <span>Extras <small>({byes} b, {legByes} lb, {wides} wd, {noBalls} nb)</small></span>
      <b>{wides + noBalls + byes + legByes}</b>
    </div>
    <div className="report-total final">
      <span>Total · {overs(row.balls)} ov</span><b>{row.runs}/{row.wickets}</b>
    </div>
    {remaining.length > 0 && <p className="remaining">
      <b>{finished ? 'Did not bat' : 'Yet to bat'}</b> · {remaining.map(p => p.name).join(', ')}
    </p>}
  </section>
}

const bowlingColumns = ['O', 'M', 'R', 'W', 'Dots', 'WD', 'NB', 'Econ']

function BowlingTable({ row, name }) {
  return <section className="report-block">
    <h2>Bowling</h2>
    {!row.bowlingOrder.length ? <p className="remaining">No deliveries yet.</p> :
      <div className="stats-scroll" tabIndex="0" aria-label="Bowling figures">
        <table className="bowling-table">
          <thead><tr><th>Bowler</th>{bowlingColumns.map(col => <th key={col}>{col}</th>)}</tr></thead>
          <tbody>
            {row.bowlingOrder.map(id => {
              const b = row.bowlers[id]
              const figures = [overs(b.balls), b.maidens, b.runs, b.wickets, b.dots, b.wides, b.noBalls, ratio(b.runs * 6, b.balls)]
              return <tr key={id}>
                <th scope="row">{name(id)}</th>
                {bowlingColumns.map((col, i) => <td key={col} data-col={col}>{figures[i] ?? 0}</td>)}
              </tr>
            })}
          </tbody>
        </table>
      </div>}
  </section>
}

function Scorecard({ row, team, name, finished }) {
  return <>
    <BattingTable row={row} team={team} name={name} finished={finished} />
    {row.falls.length > 0 && <section className="report-block">
      <h2>Fall of wickets</h2>
      <ol className="falls">
        {row.falls.map(f => <li key={f.wickets}>
          <b>{f.runs}/{f.wickets}</b> {name(f.playerId)} <small>{f.label} ov</small>
        </li>)}
      </ol>
    </section>}
    <BowlingTable row={row} name={name} />
  </>
}

function Commentary({ row }) {
  const [filter, setFilter] = useState('All balls')
  const [limit, setLimit] = useState(24)
  const deliveries = row.deliveries.filter(d => {
    if (filter === 'Wickets') return d.wicket
    if (filter === 'Boundaries') return d.boundary
    if (filter === 'Extras') return d.extra !== 'NONE'
    return true
  })
  return <section className="report-block commentary">
    <h2>Ball-by-ball commentary</h2>
    <div className="comment-filters">
      {['All balls', 'Wickets', 'Boundaries', 'Extras'].map(key =>
        <button key={key} aria-pressed={key === filter} onClick={() => { setFilter(key); setLimit(24) }}>{key}</button>)}
    </div>
    {!deliveries.length && <p className="remaining">No {filter === 'All balls' ? 'deliveries' : filter.toLowerCase()} in this innings yet.</p>}
    <ol className="comments">
      {deliveries.slice(0, limit).map(ball => <li key={ball.version}>
        <span>{ball.label}</span>
        <b className={ball.wicket ? 'out' : ball.boundary ? 'four-six' : ''}>{ball.wicket ? 'W' : ball.total}</b>
        <div>{ball.text}</div>
        <strong>{ball.runs}/{ball.wickets}</strong>
      </li>)}
    </ol>
    {limit < deliveries.length && <button className="older" onClick={() => setLimit(limit + 24)}>
      Earlier deliveries <ChevronDown />
    </button>}
  </section>
}

export default function MatchReport({ state, view, matchId, request }) {
  const [selected, setSelected] = useState(null)
  const row = state.innings.find(inn => inn.number === selected) ?? state.innings.at(-1)
  const team = id => state.teams.find(t => t.id === id)
  const people = new Map(state.teams.flatMap(t => t.players.map(p => [p.id, p.name])))
  const name = id => people.get(id)
  return <div className="match-report">
    {state.result && <p className="report-result">{state.result}</p>}
    <div className="innings-switch" aria-label="Innings">
      {state.innings.map(inn => <button key={inn.number} aria-pressed={inn.number === row.number}
        onClick={() => setSelected(inn.number)}>
        {inn.number} · {team(inn.battingTeamId).code} <b>{inn.runs}/{inn.wickets}</b>
      </button>)}
    </div>
    <div className="report-banner">
      <div><strong>{team(row.battingTeamId).name}</strong>
        <span>{row.end || (state.status === 'FINISHED' ? 'Finished' : 'Batting')} · RR {ratio(row.runs * 6, row.balls)}</span>
      </div>
      <div><strong>{row.runs}/{row.wickets}</strong><span>{overs(row.balls)} overs</span></div>
    </div>
    {view === 'insights' && <MatchAssistant key={row.number} state={state} row={row} matchId={matchId} request={request} />}
    {view === 'commentary' && <Commentary key={row.number} row={row} />}
    {view === 'scorecard' &&
      <Scorecard row={row} team={team(row.battingTeamId)} name={name} finished={!!row.end || state.status === 'FINISHED'} />}
  </div>
}
