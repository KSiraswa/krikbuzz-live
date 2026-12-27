import { useEffect, useState } from 'react'
import { Link, NavLink, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowRight, CalendarDays, CircleUserRound, House, LayoutDashboard, MapPin, Pencil, Plus, Search, Shield, UsersRound } from 'lucide-react'
import { getToken, saveToken } from './auth'
import CricketEditor from './CricketEditor'
import './cricket.css'
import AdminDashboard from './AdminDashboard'
import MatchSetup from './MatchSetup'
import LiveScore from './LiveScore'
import FanDashboard from './FanDashboard'
import './admin.css'

const roles = {
  BATTER: 'Batter', BOWLER: 'Bowler', ALL_ROUNDER: 'All-rounder', WICKET_KEEPER: 'Wicket-keeper',
}
const tabs = {
  teams: { name: 'Teams', icon: Shield, action: 'Add team', hint: 'Explore each club and its squad.' },
  players: { name: 'Players', icon: UsersRound, action: 'Add player', hint: 'Browse the squads by team and playing role.' },
  matches: { name: 'Matches', icon: CalendarDays, action: 'Schedule match', hint: 'All start times are shown in your local time zone.' },
}
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

async function request(path, options = {}) {
  const response = await fetch('/api/' + path, {
    ...options,
    signal: AbortSignal.any([AbortSignal.timeout(30000), ...(options.signal ? [options.signal] : [])]),
    headers: { Authorization: 'Bearer ' + getToken(), 'Content-Type': 'application/json' },
  })
  const result = await response.json().catch(() => null)
  if (!response.ok || !result) {
    const error = new Error(result?.error || 'Could not reach the cricket service.')
    error.status = response.status
    throw error
  }
  return result
}

function Team({ team }) {
  return <>
    <div className="code-badge">{team.code}</div>
    <h2>{team.name}</h2>
    <span className="meta"><MapPin />{team.city}</span>
    <div className="squad-links">
      <Link to={'/players?teamId=' + team.id}>{team._count.players} players <ArrowRight /></Link>
      <Link to={'/matches?teamId=' + team.id}>Matches <ArrowRight /></Link>
    </div>
  </>
}

function Player({ player }) {
  return <>
    <div className="jersey">{player.jerseyNumber != null ? '#' + player.jerseyNumber : <UsersRound />}</div>
    <h2>{player.name}</h2>
    <span className="meta">{roles[player.role]}</span>
    <Link className="squad-links" to={'/players?teamId=' + player.teamId}>
      <Shield />{player.team.name}
    </Link>
  </>
}

function Match({ match, admin, players }) {
  const { toss, homeXI, awayXI, opening } = match.setup
  const names = ids => players.filter(p => ids.includes(p.id)).map(p => p.name).join(', ')
  const winner = toss?.winnerId === match.homeTeamId ? match.homeTeam : match.awayTeam
  return <>
    <span className="format">{match.format === 'TEST' ? 'Test' : match.format}</span>
    <time dateTime={match.startsAt}>{dateFormat.format(new Date(match.startsAt))}</time>
    <h2>{match.homeTeam.name} <small>vs</small> {match.awayTeam.name}</h2>
    <span className="meta"><MapPin />{match.venue}</span>
    {!match.cancelled && <>
      {toss && <p>{winner.name} won the toss and chose to {toss.decision.toLowerCase()}.</p>}
      {homeXI.length === 11 && awayXI.length === 11 && <details className="match-summary">
        <summary>Playing XIs</summary>
        <p><b>{match.homeTeam.name}</b> · {names(homeXI)}</p>
        <p><b>{match.awayTeam.name}</b> · {names(awayXI)}</p>
        {opening && <p>Opening batters · {names([opening.strikerId, opening.nonStrikerId])}<br />
          Opening bowler · {names([opening.bowlerId])}</p>}
      </details>}
      {(match.score || match.setup.stage === 'READY') && <Link className="score-link" to={'/matches/' + match.id + '/live'}>
        {match.demo ? 'Watch demo' : match.setup.stage === 'FINISHED' ? 'Result' : match.score ? 'Live score' :
          admin ? 'Open scoring' : 'Follow match'} <ArrowRight />
      </Link>}
      {match.score && <div className="match-links">
        <Link to={'/matches/' + match.id + '/scorecard'}>Scorecard</Link>
        <Link to={'/matches/' + match.id + '/commentary'}>Commentary</Link>
        <Link to={'/matches/' + match.id + '/insights'}>Ask AI</Link>
      </div>}
      {admin && !match.score && <Link className="setup-link" to={'/admin/matches/' + match.id}>Match setup <ArrowRight /></Link>}
    </>}
  </>
}

function Directory({ section, data, admin, refresh, expired }) {
  const [params, setParams] = useSearchParams()
  const teamId = params.get('teamId') || ''
  const [search, setSearch] = useState('')
  const filter = params.get(section === 'players' ? 'role' : 'status') || ''
  function setFilter(value) {
    const key = section === 'players' ? 'role' : 'status'
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next)
  }
  const [archived, setArchived] = useState(false)
  const [editor, setEditor] = useState(null)
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (section !== 'matches') return
    const timer = setInterval(() => setNow(Date.now()), 30000)
    return () => clearInterval(timer)
  }, [section])
  const tab = tabs[section]
  const active = data.teams.filter(team => !team.archived)
  const missingTeams = (section === 'players' && !active.length) || (section === 'matches' && active.length < 2)
  const items = data[section].filter(row => {
    if (section !== 'matches' && row.archived !== archived) return false
    if (teamId && ![row.teamId, row.homeTeamId, row.awayTeamId].includes(teamId)) return false
    if (section === 'players' && filter && row.role !== filter) return false
    if (section === 'matches' && filter) {
      const status = row.cancelled ? 'cancelled' : Date.parse(row.startsAt) < now ? 'past' : 'upcoming'
      if (filter === 'ready') return row.setup.stage === 'READY' && matchesSearch(row)
      if (filter === 'live') return (row.demo || ['LIVE', 'BREAK'].includes(row.setup.stage)) && matchesSearch(row)
      if (filter === 'finished') return !row.demo && row.setup.stage === 'FINISHED' && matchesSearch(row)
      if (status !== filter || (filter === 'upcoming' && row.score)) return false
    }
    return matchesSearch(row)
  })
  function matchesSearch(row) {
    const words = [row.name, row.code, row.city, row.venue, row.format, row.jerseyNumber,
      row.team?.name, row.team?.code, row.homeTeam?.name, row.awayTeam?.name, row.homeTeam?.code, row.awayTeam?.code]
    return words.join(' ').toLowerCase().includes(search.toLowerCase().trim())
  }

  async function save(body) {
    try {
      await request(section + (editor.id ? '/' + editor.id : ''), {
        method: editor.id ? 'PATCH' : 'POST', body: JSON.stringify(body),
      })
      setEditor(null)
      refresh()
    } catch (error) {
      if (error.status === 401) expired()
      else throw error
    }
  }

  return <>
    <div className="directory-heading">
      <div><h1>{tab.name}</h1><p>{tab.hint}</p></div>
      {admin && (missingTeams ? <Link className="green-btn" to="/teams">Manage teams <ArrowRight /></Link>
        : <button className="green-btn" onClick={() => setEditor({
          ...(active.some(team => team.id === teamId) && { teamId, homeTeamId: teamId }),
        })}><Plus />{tab.action}</button>)}
    </div>
    {admin && missingTeams && <p className="notice">
      {section === 'players' ? 'Add an active team to start a squad.' : 'Add at least two active teams to schedule a match.'}
    </p>}
    <div className="filters">
      <label className="directory-search">
        <Search />
        <input type="search" placeholder={'Search ' + section} aria-label={'Search ' + section}
          value={search} onChange={e => setSearch(e.target.value)} />
      </label>
      {section !== 'teams' && <select aria-label="Team" value={teamId}
        onChange={e => setParams(e.target.value ? { teamId: e.target.value } : {})}>
        <option value="">All teams</option>
        {data.teams.map(team => <option key={team.id} value={team.id}>{team.name}</option>)}
      </select>}
      {section === 'players' && <select aria-label="Role" value={filter} onChange={e => setFilter(e.target.value)}>
        <option value="">All roles</option>
        {Object.entries(roles).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
      </select>}
      {section === 'matches' && <select aria-label="Status" value={filter} onChange={e => setFilter(e.target.value)}>
        <option value="">All matches</option><option value="upcoming">Upcoming</option>
        <option value="ready">Ready to score</option>
        <option value="live">Live</option><option value="finished">Finished</option>
        <option value="past">Past start time</option><option value="cancelled">Cancelled</option>
      </select>}
      {admin && section !== 'matches' && <select aria-label="Visibility" value={archived ? 'archived' : 'active'}
        onChange={e => setArchived(e.target.value === 'archived')}>
        <option value="active">Active</option><option value="archived">Archived</option>
      </select>}
    </div>
    <div className="directory-list">
      {items.map(row => <article className="cricket-card" key={row.id}>
        {admin && !row.score && <button className="icon-btn edit" aria-label={'Edit ' + (row.name || row.homeTeam.name + ' vs ' + row.awayTeam.name)}
          onClick={() => setEditor(row)}><Pencil /></button>}
        {row.cancelled && <strong className="cancelled">Cancelled</strong>}
        {section === 'teams' ? <Team team={row} /> : section === 'players' ? <Player player={row} /> :
          <Match match={row} admin={admin} players={data.players} />}
      </article>)}
    </div>
    {!items.length && <div className="empty-list">
      <tab.icon />
      <h2>{search || teamId || filter || archived ? 'No matching ' + section : 'No ' + section + ' yet'}</h2>
      <p>{search || teamId || filter || archived ? 'Try another search or filter.'
        : admin && !missingTeams ? 'Use “' + tab.action + '” to get started.' : 'Check back for updates.'}</p>
    </div>}
    {editor && <CricketEditor section={section} record={editor} teams={data.teams}
      roles={roles} onClose={() => setEditor(null)} onSave={save} />}
  </>
}

export default function Cricket({ section, user, logout, busy }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const navigate = useNavigate()
  const { matchId } = useParams()
  const admin = user.role === 'ADMIN'
  const dashboard = section === 'admin'
  const live = ['live', 'scorecard', 'commentary', 'insights'].includes(section)
  const fan = section === 'home' || section === 'history'
  const titles = { home: 'Match centre', history: 'Match history', live: 'Live score',
    admin: 'Admin dashboard', scorecard: 'Scorecard', commentary: 'Commentary', insights: 'Ask Krikbuzz' }
  const match = data?.matches.find(item => item.id === matchId)

  async function saveSetup(body) {
    try {
      const result = await request('matches/' + matchId + '/setup', { method: 'PUT', body: JSON.stringify(body) })
      setData(previous => ({
        ...previous, matches: previous.matches.map(row => row.id === matchId ? result.match : row),
      }))
    } catch (err) {
      if (err.status === 401) {
        saveToken(null)
        navigate('/login', { replace: true })
      } else if (err.status === 403) {
        navigate('/account', { replace: true })
      } else throw err
    }
  }

  function refresh() {
    setError('')
    setRevision(value => value + 1)
  }

  useEffect(() => {
    if (fan) return
    const controller = new AbortController()
    const options = { signal: controller.signal }
    const suffix = admin ? '?includeArchived=true' : ''
    const requests = live
      ? [request('matches/' + matchId, options).then(({ match }) => ({ matches: [match] }))]
      : [request('teams' + suffix, options), request('players' + suffix, options), request('matches', options)]
    Promise.all(requests)
      .then(parts => {
        const result = Object.assign({}, ...parts)
        if (dashboard) result.matches = result.matches.filter(match => !match.demo)
        if (!controller.signal.aborted) setData(result)
      }).catch(err => {
        if (controller.signal.aborted) return
        if (err.status === 401) {
          saveToken(null)
          navigate('/login', { replace: true })
        } else if (live && [400, 404].includes(err.status)) setData({ matches: [] })
        else setError('Could not load cricket data. Please try again.')
      })
    return () => controller.abort()
  }, [admin, revision, navigate, live, fan, matchId, dashboard])

  return (
    <div className="cricket">
      <title>{titles[section] || tabs[section].name} | Krikbuzz Live</title>
      <header>
        <div className="cricket-bar">
          <Link to="/" className="brand"><img src="/ball.svg" alt="" width="38" height="38" />Krikbuzz <span>Live</span></Link>
          <nav aria-label="Cricket">
            <NavLink to="/" end><House />Home</NavLink>
            {Object.entries(tabs).map(([key, tab]) =>
              <NavLink key={key} to={'/' + key}><tab.icon />{tab.name}</NavLink>)}
            {admin && <NavLink to="/admin"><LayoutDashboard />Admin</NavLink>}
          </nav>
          <Link className="profile-link" to="/account"><CircleUserRound /> Account</Link>
        </div>
      </header>
      <main>
        {error && <div role="alert">{error} <button className="green-btn" onClick={refresh}>Retry</button></div>}
        {fan && <FanDashboard user={user} history={section === 'history'} request={request} />}
        {!fan && !data && !error && <p role="status">Loading {section}…</p>}
        {data && dashboard && !matchId && <AdminDashboard data={data} logout={logout} busy={busy} />}
        {data && dashboard && matchId && (match
          ? <MatchSetup key={match.id + ':' + match.setup.version} match={match} players={data.players}
            roles={roles} save={saveSetup} />
          : <p role="alert">Fixture not found. <Link to="/admin">Back to dashboard</Link></p>)}
        {data && live && (match
          ? <LiveScore key={match.id + section} match={match} admin={admin} request={request} view={section} />
          : <p role="alert">Fixture not found. <Link to="/matches">Back to matches</Link></p>)}
        {data && !dashboard && !live && !fan && <Directory key={section} section={section} data={data} admin={admin} refresh={refresh}
          expired={() => { saveToken(null); navigate('/login', { replace: true }) }} />}
      </main>
    </div>
  )
}
