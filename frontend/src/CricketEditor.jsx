import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'

const titles = { teams: 'team', players: 'player', matches: 'match' }

function localTime(value) {
  if (!value) return ''
  const date = new Date(value)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

function TeamSelect({ name, label, teams, initial }) {
  return (
    <label>{label}
      <select name={name} required defaultValue={initial || ''}>
        <option value="" disabled>Choose a team</option>
        {teams.filter(team => !team.archived || team.id === initial).map(team =>
          <option key={team.id} value={team.id}>{team.name}{team.archived ? ' (archived)' : ''}</option>
        )}
      </select>
    </label>
  )
}

export default function CricketEditor({ section, record, teams, roles, onClose, onSave }) {
  const dialog = useRef(null)
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const editing = Boolean(record.id)
  const match = section === 'matches'
  const status = match ? 'cancelled' : 'archived'

  useEffect(() => {
    const modal = dialog.current
    modal.showModal()
    return () => modal.close()
  }, [])

  async function submit(event) {
    event.preventDefault()
    const data = Object.fromEntries(new FormData(event.currentTarget))
    if (editing) data[status] = Boolean(data[status])
    if (section === 'players') data.jerseyNumber = data.jerseyNumber === '' ? null : Number(data.jerseyNumber)
    if (match) {
      if (data.homeTeamId === data.awayTeamId) return setError('Choose two different teams.')
      data.startsAt = new Date(data.startsAt).toISOString()
    }
    setPending(true)
    try {
      await onSave(data)
    } catch (err) {
      setError(err.message)
      setPending(false)
    }
  }

  return (
    <dialog className="editor" ref={dialog} aria-labelledby="editor-title"
      onCancel={event => pending ? event.preventDefault() : onClose()}>
      <div className="editor-heading">
        <h2 id="editor-title">{editing ? 'Edit' : match ? 'Schedule' : 'Add'} {titles[section]}</h2>
        <button className="icon-btn" type="button" disabled={pending} onClick={onClose} aria-label="Close"><X /></button>
      </div>
      <form onSubmit={submit}>
        {!match && <label>{section === 'teams' ? 'Team name' : 'Player name'}
          <input name="name" required maxLength={80} defaultValue={record.name} />
        </label>}
        {section === 'teams' && <>
          <label>Short code
            <input name="code" required pattern="[a-zA-Z0-9]{2,6}" maxLength={6}
              placeholder="2–6 letters or numbers" defaultValue={record.code} />
          </label>
          <label>Home city<input name="city" required maxLength={80} defaultValue={record.city} /></label>
        </>}
        {section === 'players' && <>
          <TeamSelect name="teamId" label="Team" teams={teams} initial={record.teamId} />
          <label>Playing role
            <select name="role" required defaultValue={record.role || ''}>
              <option disabled value="">Choose a role</option>
              {Object.entries(roles).map(([value, role]) => <option value={value} key={value}>{role}</option>)}
            </select>
          </label>
          <label>Jersey number (optional)
            <input name="jerseyNumber" type="number" min="0" max="999" defaultValue={record.jerseyNumber ?? ''} />
          </label>
        </>}
        {match && <>
          <TeamSelect name="homeTeamId" label="Home team" teams={teams} initial={record.homeTeamId} />
          <TeamSelect name="awayTeamId" label="Away team" teams={teams} initial={record.awayTeamId} />
          <label>Format
            <select name="format" defaultValue={record.format || 'T20'}>
              <option>T10</option><option>T20</option><option>ODI</option><option value="TEST">Test</option>
            </select>
          </label>
          <label>Venue<input name="venue" maxLength={120} required defaultValue={record.venue} /></label>
          <label>Start time ({Intl.DateTimeFormat().resolvedOptions().timeZone})
            <input name="startsAt" type="datetime-local" required defaultValue={localTime(record.startsAt)} />
          </label>
        </>}
        {match && record.setup?.homeXI.length > 0 && <p>
          Changing teams or format starts a fresh setup. Rescheduling keeps the saved selections.
        </p>}
        {editing && <label className="status-option">
          <input type="checkbox" name={status} defaultChecked={record[status]} />
          {match ? 'Cancelled' : 'Archived'}
        </label>}
        {error && <p role="alert">{error}</p>}
        <button className="green-btn" disabled={pending}>
          {pending ? 'Saving…' : editing ? 'Save changes' : match ? 'Schedule match' : 'Add ' + titles[section]}
        </button>
      </form>
    </dialog>
  )
}
