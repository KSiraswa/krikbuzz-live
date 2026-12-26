import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, Check, CheckCircle2 } from 'lucide-react'

const steps = ['Playing XIs', 'Toss', 'First innings', 'Ready']
const stageIndex = { SCHEDULED: 0, REVIEW: 0, LINEUPS: 1, TOSS: 2, READY: 3 }

function Squad({ team, players, roles, selected, change }) {
  const squad = players.filter(player => !player.archived && player.teamId === team.id)
  const full = selected.length === 11

  function toggle(playerId) {
    change(selected.includes(playerId) ? selected.filter(value => value !== playerId) : [...selected, playerId])
  }

  return <section className="squad-panel" aria-label={team.name}>
    <div className="squad-title">
      <h2>{team.name}</h2>
      <strong className={full ? 'complete' : ''}>{selected.length} / 11</strong>
    </div>
    <div className="squad-tools">
      <Link to={'/players?teamId=' + team.id}>Manage squad</Link>
      {squad.length === 11 && !full && <button type="button" onClick={() => change(squad.map(p => p.id))}>
        Select all 11
      </button>}
      {selected.length > 0 && <button type="button" onClick={() => change([])}>Clear</button>}
    </div>
    {squad.length < 11 && <p className="squad-warning">Add {11 - squad.length} more to field an XI.</p>}
    {squad.map(player => {
      const checked = selected.includes(player.id)
      return <label key={player.id} className={'member' + (checked ? ' chosen' : '')}>
        <input type="checkbox" checked={checked} disabled={!checked && full} onChange={() => toggle(player.id)} />
        <span>{player.name}{player.jerseyNumber != null && <small> #{player.jerseyNumber}</small>}</span>
        <small>{roles[player.role]}</small>
      </label>
    })}
  </section>
}

function Pick({ label, options, value, change, exclude }) {
  return <label className="setup-pick">{label}
    <select value={value} onChange={event => change(event.target.value)} required>
      <option value="" disabled>Choose {label.toLowerCase()}</option>
      {options.map(item => <option key={item.id} value={item.id} disabled={item.id === exclude}>
        {item.name}{item.jerseyNumber != null ? ' #' + item.jerseyNumber : ''}
      </option>)}
    </select>
  </label>
}

function sameXI(a, b) {
  return a.length === b.length && a.every(player => b.includes(player))
}

export default function MatchSetup({ match, players, roles, save }) {
  const { setup, homeTeam, awayTeam } = match
  const savedStep = stageIndex[setup.stage] ?? 0
  const [step, setStep] = useState(savedStep)
  const [home, setHome] = useState(setup.homeXI)
  const [away, setAway] = useState(setup.awayXI)
  const [winnerId, setWinner] = useState(setup.toss?.winnerId || '')
  const [decision, setDecision] = useState(setup.toss?.decision || '')
  const [strikerId, setStriker] = useState(setup.opening?.strikerId || '')
  const [nonStrikerId, setPartner] = useState(setup.opening?.nonStrikerId || '')
  const [bowlerId, setBowler] = useState(setup.opening?.bowlerId || '')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const changedXI = !sameXI(home, setup.homeXI) || !sameXI(away, setup.awayXI)
  const changedToss = winnerId !== setup.toss?.winnerId || decision !== setup.toss?.decision
  const homeBats = (winnerId === homeTeam.id) === (decision === 'BAT')
  const [batting, bowling] = homeBats ? [homeTeam, awayTeam] : [awayTeam, homeTeam]
  const batters = players.filter(player => (homeBats ? home : away).includes(player.id))
  const bowlers = players.filter(player => (homeBats ? away : home).includes(player.id))
  const onField = playerId => players.find(player => player.id === playerId)?.name
  const limit = setup.overLimit ? setup.overLimit + ' overs per side' : 'No fixed over limit'
  const canContinue = step < savedStep && ((step === 0 && !changedXI) || (step === 1 && !changedToss))
  const blocked = match.cancelled || homeTeam.archived || awayTeam.archived

  async function submit(event) {
    event.preventDefault()
    if (pending) return
    if (canContinue) return setStep(step + 1)
    const body = { version: setup.version, homeXI: home, awayXI: away }
    if (step >= 1) body.toss = { winnerId, decision }
    if (step === 2) body.opening = { strikerId, nonStrikerId, bowlerId }
    setPending(true)
    setError('')
    try {
      await save(body)
      window.scrollTo(0, 0)
    } catch (err) {
      setError(err.message)
      setPending(false)
    }
  }

  function edit(index) {
    // Only saved selections from earlier steps may feed a later step.
    setHome(setup.homeXI)
    setAway(setup.awayXI)
    setWinner(setup.toss?.winnerId || '')
    setDecision(setup.toss?.decision || '')
    setStriker(setup.opening?.strikerId || '')
    setPartner(setup.opening?.nonStrikerId || '')
    setBowler(setup.opening?.bowlerId || '')
    setError('')
    setStep(index)
  }

  return <div className="match-setup">
    <Link to="/admin"><ArrowLeft /> Admin dashboard</Link>
    <div className="setup-heading">
      <span>{match.format} · {limit}</span>
      <h1>{homeTeam.name} <small>vs</small> {awayTeam.name}</h1>
      <p>{match.venue} · {new Date(match.startsAt).toLocaleString()}</p>
    </div>
    {match.score ? <section className="setup-box">
      <h2>Match setup is locked</h2>
      <Link to={'/matches/' + match.id + '/live'}>View scoreboard</Link>
    </section> : blocked ? <p role="alert">This fixture is unavailable. Check the teams and fixture status.</p> : <>
      <nav className="setup-steps" aria-label="Setup steps">
        {steps.map((label, index) => <button key={label} type="button"
          disabled={pending || index > savedStep || index === step}
          aria-current={index === step ? 'step' : undefined} onClick={() => edit(index)}>
          <span>{index < savedStep ? <Check /> : index + 1}</span>{label}
        </button>)}
      </nav>
      {step === 3 ? <section className="setup-box ready-summary">
        <CheckCircle2 />
        <h2>Ready to score</h2>
        <p>Both XIs confirmed. {winnerId === homeTeam.id ? homeTeam.name : awayTeam.name} won the toss and chose to {decision.toLowerCase()}.</p>
        <dl>
          <dt>Batting first</dt><dd>{batting.name}</dd>
          <dt>Striker</dt><dd>{onField(strikerId)}</dd>
          <dt>Non-striker</dt><dd>{onField(nonStrikerId)}</dd>
          <dt>Opening bowler</dt><dd>{onField(bowlerId)} · {bowling.name}</dd>
        </dl>
        <Link className="green-btn" to={'/matches/' + match.id + '/live'}>Open scoring</Link>
        <p><Link to="/admin">Return to dashboard</Link></p>
      </section> : <form onSubmit={submit}>
        {step === 0 && <>
          {setup.stage === 'REVIEW' && <p className="squad-warning">The squads changed. Replace unavailable players and confirm both XIs again.</p>}
          <div className="squad-columns">
            <Squad team={homeTeam} players={players} roles={roles} selected={home} change={setHome} />
            <Squad team={awayTeam} players={players} roles={roles} selected={away} change={setAway} />
          </div>
        </>}
        {step === 1 && <section className="setup-box">
          <h2>Record the toss</h2>
          <Pick label="Toss winner" value={winnerId} change={setWinner} options={[homeTeam, awayTeam]} />
          <fieldset>
            <legend>Decision</legend>
            {['BAT', 'BOWL'].map(value => <label key={value}>
              <input type="radio" name="decision" required checked={decision === value} onChange={() => setDecision(value)} />
              {value === 'BAT' ? 'Bat first' : 'Bowl first'}
            </label>)}
          </fieldset>
          {winnerId && decision && <p>{batting.name} will bat first.</p>}
        </section>}
        {step === 2 && <section className="setup-box">
          <h2>First innings</h2>
          <p>{batting.name} batting · {bowling.name} bowling</p>
          <Pick label="Striker" options={batters} value={strikerId} exclude={nonStrikerId} change={setStriker} />
          <Pick label="Non-striker" options={batters} value={nonStrikerId} exclude={strikerId} change={setPartner} />
          <Pick label="Opening bowler" options={bowlers} value={bowlerId} change={setBowler} />
        </section>}
        <div className="setup-actions">
          {step < savedStep - 1 && !canContinue && <p>Saving these changes will reopen the later steps for confirmation.</p>}
          {error && <p role="alert">{error} <button type="button" onClick={() => location.reload()}>Reload</button></p>}
          <button className="green-btn" disabled={pending || (step === 0 && (home.length !== 11 || away.length !== 11))}>
            {pending ? 'Saving…' : canContinue ? 'Continue' : ['Confirm playing XIs', 'Save toss', 'Prepare innings'][step]}
          </button>
        </div>
      </form>}
    </>}
  </div>
}
