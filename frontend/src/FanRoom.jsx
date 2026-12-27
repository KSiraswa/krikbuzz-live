import { useEffect, useRef, useState } from 'react'
import { MessageCircle, Radio, Send, Trophy } from 'lucide-react'
import './room.css'

function Chat({ path, request, messages, connected }) {
  const [history, setHistory] = useState(null)
  const [pending, setPending] = useState(false)
  const [draft, setDraft] = useState('')
  const [error, setError] = useState('')
  const [offline, setOffline] = useState(false)
  const log = useRef(null)
  const follow = useRef(true)
  useEffect(() => {
    const controller = new AbortController()
    const refresh = () => request(path + '/chat', { signal: controller.signal }).then(data => {
      setHistory(data.messages)
      setOffline(false)
    }).catch(() => { if (!controller.signal.aborted) setOffline(true) })
    refresh()
    const timer = setInterval(refresh, connected ? 30000 : 6000)
    return () => { clearInterval(timer); controller.abort() }
  }, [connected, request, path])

  const unique = new Map([...(history || []), ...messages].map(m => [m.id, m]))
  const rows = Array.from(unique.values()).sort((a, b) => a.id - b.id).slice(-50)
  const lastId = rows.at(-1)?.id
  useEffect(() => {
    if (follow.current) log.current.scrollTop = log.current.scrollHeight
  }, [lastId])

  async function post(event) {
    event.preventDefault()
    if (pending || !draft.trim()) return
    setPending(true)
    setError('')
    try {
      const { message } = await request(path + '/chat', { method: 'POST', body: JSON.stringify({ text: draft }) })
      follow.current = true
      setHistory(previous => [...(previous || []).slice(-49), message])
      setDraft('')
      log.current.scrollTop = log.current.scrollHeight
    } catch (err) {
      setError(err.message || 'Message failed. Try again.')
    } finally { setPending(false) }
  }

  return <section className="score-box chat-panel">
    <h2><MessageCircle /> Fan chat</h2>
    <p>Visible to everyone following this match. Keep personal details private.</p>
    <div role="log" aria-label="Fan messages" tabIndex="0" ref={log} className="chat-log"
      onScroll={({ currentTarget: box }) => {
        follow.current = box.scrollHeight - box.scrollTop - box.clientHeight < 32
      }}>
      {!rows.length && <p>{offline ? 'Chat unavailable. Retrying…' : history ? 'Start the conversation.' : 'Loading messages…'}</p>}
      {rows.map(item => <div key={item.id}>
        <strong>{item.user.name}</strong>
        <time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time>
        <div>{item.text}</div>
      </div>)}
    </div>
    <form onSubmit={post}>
      <input aria-label="Chat message" placeholder="Write a message" maxLength={280} required
        readOnly={pending} value={draft} onChange={event => setDraft(event.target.value)} />
      <button className="green-btn" aria-label="Send message" disabled={pending || !draft.trim()}><Send /></button>
    </form>
    {error && <p role="alert">{error}</p>}
  </section>
}

function Quiz({ path, request, round }) {
  const [data, setData] = useState(null)
  const [revision, refresh] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    const load = () => request(path + '/leaderboard', { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) setData(result) })
      .catch(() => { if (!controller.signal.aborted) setError('Could not refresh the quiz.') })
    load()
    const timer = setInterval(load, 15000)
    return () => { controller.abort(); clearInterval(timer) }
  }, [request, path, round, revision])

  const quiz = data?.quiz
  async function submit(answer) {
    setBusy(true)
    setError('')
    try {
      const { entry } = await request(path + '/predictions', {
        method: 'POST', body: JSON.stringify({ round: quiz.round, answer }),
      })
      setData({ ...data, quiz: { ...quiz, entry } })
    } catch (err) { setError(err.message) }
    finally { setBusy(false); refresh(v => v + 1) }
  }
  return <section className="score-box quiz-panel">
    <h2><Trophy /> Scoring quiz</h2>
    <p>One try per question. Earn one point for a correct answer.</p>
    {!data && !error && <p>Loading quiz…</p>}
    {quiz && <>
      <h3>{quiz.prompt}</h3>
      <div className="quiz-options">{quiz.options.map(n => <button key={n} aria-label={'Answer ' + n} aria-pressed={quiz.entry?.answer === n}
        disabled={busy || !!quiz.entry} onClick={() => submit(n)}>{n}</button>)}</div>
      {quiz.entry && <p role="status">{quiz.entry.correct ? 'Correct! One point earned.' : 'Try the next question.'}</p>}
      <h3>Match leaderboard</h3>
      {!data.leaderboard.length && <p>No points yet.</p>}
      <ol>{data.leaderboard.map((player, index) =>
        <li key={index}><b>{player.points} pts</b>{player.name}</li>)}</ol>
    </>}
    {error && <p role="alert">{error} <button onClick={() => { setError(''); refresh(v => v + 1) }}>Refresh</button></p>}
  </section>
}

export default function FanRoom({ matchId, request, messages, connected, round }) {
  const path = 'matches/' + matchId
  return <div id="fan-room">
    <h2><Radio /> Around the ground</h2>
    <div className="fan-room-grid">
      <Chat path={path} request={request} messages={messages} connected={connected} />
      <Quiz path={path} request={request} round={round} />
    </div>
  </div>
}
