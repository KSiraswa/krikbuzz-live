import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeft, ArrowRight, CalendarDays, History, Radio, Search, Star } from 'lucide-react'
import { saveToken } from './auth'
import useMatchFeed from './useMatchFeed'

const statusNames = { LIVE: 'Live', BREAK: 'Innings break', SCHEDULED: 'Scheduled', FINISHED: 'Result', CANCELLED: 'Cancelled' }
const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
const isLive = match => match.demo || ['LIVE', 'BREAK'].includes(match.status)
const isPast = match => !match.demo && ['FINISHED', 'CANCELLED'].includes(match.status)
const overs = balls => Math.floor(balls / 6) + '.' + balls % 6
const newest = (a, b) => Date.parse(b.updatedAt || b.startsAt) - Date.parse(a.updatedAt || a.startsAt)

function ScoreLine({ match, side }) {
  const innings = match.innings.filter(row => row.teamId === match[side + 'TeamId'])
  return <div className="team-line">
    <span className="team-initial">{match[side + 'Code']}</span>
    <strong>{match[side + 'Name']}</strong>
    <div>{innings.map((row, i) => <div key={i}>
      <b>{row.runs}/{row.wickets}</b> <small>({overs(row.balls)})</small>
    </div>)}</div>
  </div>
}

function MatchCard({ match, featured = false }) {
  const current = match.innings.at(-1)
  const chasing = current?.target && match.status === 'LIVE'
  const team = current?.teamId === match.homeTeamId ? match.homeName : match.awayName
  const path = '/matches/' + match.id
  return <article className={'fan-card' + (featured ? ' feature' : '')}>
    <div className="fan-card-top">
      <span className={'fan-status ' + match.status}>{isLive(match) && <Radio />}{statusNames[match.status]}</span>
      <span>{match.format} · {match.venue}{match.result && ' · ' + date.format(new Date(match.startsAt))}</span>
    </div>
    <ScoreLine match={match} side="home" />
    <ScoreLine match={match} side="away" />
    <p>{match.result || (chasing ? team + ' need ' + (current.target - current.runs) + ' more'
      : match.status === 'LIVE' ? team + ' batting'
        : match.status === 'BREAK' ? team + ' innings complete' : date.format(new Date(match.startsAt)))}</p>
    {match.status !== 'CANCELLED' && <div className="fan-links">
      <Link to={path + '/live'}>{match.demo ? 'Watch demo' : match.status === 'SCHEDULED' ? 'Follow match' : match.result ? 'Result' : 'Live score'} <ArrowRight /></Link>
      {current && <>
        <Link to={path + '/scorecard'}>Scorecard</Link>
        <Link to={path + '/commentary'}>Commentary</Link>
        <Link to={path + '/insights'}>Ask AI</Link>
      </>}
    </div>}
  </article>
}

function readFavourites(key) {
  try {
    const saved = JSON.parse(localStorage.getItem(key))
    return Array.isArray(saved) ? saved : []
  } catch { return [] }
}

function FavouriteTeams({ teams, favourites, toggle, stored }) {
  const [query, setQuery] = useState('')
  const filtered = teams.filter(team => (team.name + ' ' + team.code).toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => Number(favourites.includes(b.id)) - Number(favourites.includes(a.id)))
  return <aside className="favourites">
    <h2><Star /> My teams</h2>
    <p>{stored ? 'Star teams to follow their fixtures here.' : 'Changes only apply until you leave this page.'}</p>
    {teams.length > 5 && <input type="search" value={query} onChange={e => setQuery(e.target.value)}
      aria-label="Find a team" placeholder="Find a team" />}
    <div className="star-teams">
      {filtered.map(team => <button key={team.id} aria-pressed={favourites.includes(team.id)}
        onClick={() => toggle(team.id)}>
        {team.name}<Star />
      </button>)}
    </div>
    {!filtered.length && <p>{query ? 'No teams found.' : 'No active teams yet.'}</p>}
    <Link to="/teams">Team directory <ArrowRight /></Link>
  </aside>
}

export default function FanDashboard({ user, history, request }) {
  const navigate = useNavigate()
  const key = 'krikbuzz.teams.' + user.id
  const [favourites, setFavourites] = useState(() => readFavourites(key))
  const [stored, setStored] = useState(true)
  const [matches, setMatches] = useState(null)
  const [teams, setTeams] = useState([])
  const [failed, setFailed] = useState(false)
  const [teamError, setTeamError] = useState(false)
  const [query, setQuery] = useState('')
  const [format, setFormat] = useState('')
  const [filter, setFilter] = useState('All')
  const [limit, setLimit] = useState(8)
  const latest = useRef(0)

  function toggle(id) {
    const next = favourites.includes(id) ? favourites.filter(item => item !== id) : [...favourites, id]
    setFavourites(next)
    try {
      localStorage.setItem(key, JSON.stringify(next))
      setStored(true)
    } catch { setStored(false) }
  }

  const loadTeams = useCallback(signal => {
    if (history) return
    request('teams', { signal })
      .then(result => {
        if (signal?.aborted) return
        setTeams(result.teams)
        setTeamError(false)
      })
      .catch(() => { if (!signal?.aborted) setTeamError(true) })
  }, [history, request])

  const sync = useCallback(async signal => {
    const sequence = ++latest.current
    try {
      const data = await request('match-centre', { signal })
      if (signal?.aborted || latest.current !== sequence) return
      setMatches(data.matches)
      setFailed(false)
    } catch (error) {
      if (signal?.aborted || latest.current !== sequence) return
      if (error.status === 401) {
        saveToken(null)
        navigate('/login', { replace: true })
      } else setFailed(true)
    }
  }, [navigate, request])
  const connected = useMatchFeed('all', sync)

  useEffect(() => {
    if (history) return
    const controller = new AbortController()
    loadTeams(controller.signal)
    return () => controller.abort()
  }, [history, loadTeams])

  useEffect(() => {
    if (!history && !failed && matches && teamError) loadTeams()
  }, [history, failed, matches, teamError, loadTeams])

  const follows = m => favourites.includes(m.homeTeamId) || favourites.includes(m.awayTeamId)
  const live = (matches || []).filter(isLive).sort(newest)
  const scheduled = (matches || []).filter(m => m.status === 'SCHEDULED')
  const results = (matches || []).filter(isPast).sort(newest)
  const all = [...live, ...scheduled, ...results]
  const featured = live.find(follows) || live[0] || scheduled.find(follows) || scheduled[0]
    || results.find(m => m.status === 'FINISHED')
  const categories = history ? ['All', 'Finished', 'Cancelled', 'My teams'] : ['All', 'Live', 'Scheduled', 'Results', 'My teams']
  const showFeature = !history && filter === 'All' && !query && !format
  const visible = (history ? results : all).filter(match => {
    if (showFeature && match.id === featured?.id) return false
    if (filter === 'Live' && !isLive(match)) return false
    if (filter === 'Results' && !isPast(match)) return false
    if (['Scheduled', 'Finished', 'Cancelled'].includes(filter) && match.status !== filter.toUpperCase()) return false
    if (filter === 'My teams' && !follows(match)) return false
    if (format && format !== match.format) return false
    const text = [match.homeName, match.awayName, match.homeCode, match.awayCode, match.venue].join(' ')
    return text.toLowerCase().includes(query.trim().toLowerCase())
  })
  const noMatches = matches && !all.length

  return <div className="fan-dashboard">
    <div className="fan-heading">
      <div>
        <h1>{history ? 'Match history' : 'Match centre'}</h1>
        <p>{history ? 'Results and cancellations, newest first.' : live.length + ' live · ' + scheduled.length + ' scheduled'}</p>
      </div>
      {history ? <Link to="/"><ArrowLeft /> Match centre</Link> : <Link to="/history"><History /> Match history</Link>}
    </div>
    {failed && <p role="alert">Could not refresh matches. <button onClick={() => sync()}>Retry</button></p>}
    {!matches && !failed && <p role="status">Loading matches…</p>}
    {matches && <>
      {!history && <div className="fan-top">
        {featured ? <MatchCard match={featured} featured /> : <section className="fan-intro">
          <h2>Follow the game.</h2>
          <p>{noMatches ? 'Live scores, upcoming fixtures and results will appear here.' : 'No active fixtures right now.'}</p>
          <Link to={user.role === 'ADMIN' ? '/admin' : '/matches/demo/live'}>
            {user.role === 'ADMIN' ? 'Open admin dashboard' : 'Watch the T10 demo'} <ArrowRight />
          </Link>
        </section>}
        {teamError ? <p role="alert">Teams unavailable. <Link to="/teams">Open directory</Link></p>
          : <FavouriteTeams teams={teams} favourites={favourites} toggle={toggle} stored={stored} />}
      </div>}
      {!history && (featured || user.role === 'ADMIN') && <Link className="demo-link" to="/matches/demo/live">
        <Radio /> Watch the looping T10 demo · Kochi Waves vs Jaipur Suns <ArrowRight />
      </Link>}
      {(!noMatches || history) && <section className="fan-feed">
        <div className="fan-heading">
          <h2>{history ? 'Past fixtures' : 'Browse matches'}</h2>
          <span className="feed-signal"><Radio />{failed ? 'Waiting for data' : connected ? 'Connected' : 'Reconnecting'}</span>
        </div>
        <div className="fan-filters">
          <div>{categories.map(tab => <button key={tab} aria-pressed={filter === tab}
            onClick={() => { setFilter(tab); setLimit(8) }}>{tab}</button>)}</div>
          <label className="directory-search">
            <Search /><input type="search" aria-label="Search matches" placeholder="Team or venue" value={query}
              onChange={e => { setQuery(e.target.value); setLimit(8) }} />
          </label>
          <select aria-label="Format" value={format} onChange={e => { setFormat(e.target.value); setLimit(8) }}>
            <option value="">All formats</option><option>T10</option><option>T20</option>
            <option>ODI</option><option value="TEST">Test</option>
          </select>
        </div>
        <div className="fan-list">
          {visible.slice(0, limit).map(match => <MatchCard key={match.id} match={match} />)}
        </div>
        {!visible.length && <div className="empty-list">
          <CalendarDays />
          <h2>{showFeature && featured ? 'No other matches yet' : 'No matching fixtures'}</h2>
          <p>{filter === 'My teams' && !favourites.length ? 'Star a team in the match centre to see its fixtures.'
            : history && !results.length ? 'Finished and cancelled fixtures will appear here.'
              : showFeature ? 'Check back for new fixtures.' : 'Try a different team or filter.'}</p>
        </div>}
        {visible.length > limit && <button className="green-btn" onClick={() => setLimit(limit + 8)}>Show more matches</button>}
      </section>}
    </>}
  </div>
}
