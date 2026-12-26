import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, CalendarDays, CheckCircle2, LogOut, Shield, UsersRound } from 'lucide-react'

const stages = {
  SCHEDULED: 'Pick XIs', LINEUPS: 'Record toss', TOSS: 'Set openers',
  READY: 'Ready', REVIEW: 'Review XIs', CANCELLED: 'Cancelled',
  LIVE: 'Live', BREAK: 'Innings break', FINISHED: 'Finished',
}

function Metric({ icon: Icon, label, count, path }) {
  return <Link to={path} className="metric">
    <Icon /><span>{label}</span><b>{count}</b><ArrowRight />
  </Link>
}

export default function AdminDashboard({ data, logout, busy }) {
  const [filter, setFilter] = useState('active')
  const active = data.matches.filter(m => !m.cancelled && m.setup.stage !== 'FINISHED')
  const ready = active.filter(m => m.setup.stage === 'READY')
  const list = data.matches.filter(match => {
    if (filter === 'cancelled') return match.cancelled
    if (filter === 'ready') return match.setup.stage === 'READY'
    if (filter === 'pending') return !match.cancelled && !match.score && match.setup.stage !== 'READY'
    if (filter === 'finished') return match.setup.stage === 'FINISHED'
    if (filter === 'live') return ['LIVE', 'BREAK'].includes(match.setup.stage)
    return !match.cancelled && match.setup.stage !== 'FINISHED'
  })

  return <>
    <div className="directory-heading">
      <div><h1>Admin dashboard</h1><p>Manage squads and prepare each fixture for scoring.</p></div>
      <button className="quiet-action" onClick={logout} disabled={busy}><LogOut /> Log out</button>
    </div>
    <div className="metrics">
      <Metric icon={Shield} label="Active teams" count={data.teams.filter(t => !t.archived).length} path="/teams" />
      <Metric icon={UsersRound} label="Players" count={data.players.filter(p => !p.archived).length} path="/players" />
      <Metric icon={CalendarDays} label="Fixtures" count={active.length} path="/matches" />
      <Metric icon={CheckCircle2} label="Ready to score" count={ready.length} path="/matches?status=ready" />
    </div>
    <section className="fixture-panel">
      <div className="fixture-heading">
        <h2>Match preparation</h2>
        <select aria-label="Filter fixtures" value={filter} onChange={e => setFilter(e.target.value)}>
          <option value="active">Active fixtures</option>
          <option value="pending">Needs setup</option>
          <option value="ready">Ready to score</option>
          <option value="live">In progress</option>
          <option value="finished">Finished</option>
          <option value="cancelled">Cancelled</option>
        </select>
      </div>
      {list.map(match => <div className="fixture-row" key={match.id}>
        <div>
          <strong>{match.homeTeam.name} <small>vs</small> {match.awayTeam.name}</strong>
          <p>{match.format} · {match.venue} · {new Date(match.startsAt).toLocaleString(undefined,
            { dateStyle: 'medium', timeStyle: 'short' })}</p>
        </div>
        <span className={'step-label ' + match.setup.stage}>{stages[match.setup.stage]}</span>
        {match.cancelled ? <Link to="/matches?status=cancelled">Manage <ArrowRight /></Link>
          : match.score || match.setup.stage === 'READY' ? <Link to={'/matches/' + match.id + '/live'}>
            {match.setup.stage === 'FINISHED' ? 'Result' : 'Scoring'} <ArrowRight /></Link>
          : <Link to={'/admin/matches/' + match.id}>Open setup <ArrowRight /></Link>}
      </div>)}
      {!list.length && <div className="no-fixtures">
        <CalendarDays />
        <h2>{data.matches.length ? 'No matching fixtures' : 'Prepare your first fixture'}</h2>
        {!data.matches.length && <p>Add two teams, build their squads and schedule a match.</p>}
      </div>}
      <Link className="fixture-footer" to="/matches">Manage fixtures <ArrowRight /></Link>
    </section>
  </>
}
