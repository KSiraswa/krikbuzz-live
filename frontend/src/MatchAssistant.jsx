import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUp, ChartColumn, Mic, Sparkles } from 'lucide-react'
import { analyse, describeOver, highlightReason } from './matchInsights'
import './assistant.css'

const suggestions = ['Match summary', 'Top scorer', 'Best bowler', 'Last wicket', 'Biggest over', 'Extras', 'Boundaries']
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition

function OverChart({ totals }) {
  const [selected, setSelected] = useState(null)
  const visible = totals.slice(-10)
  const current = visible.find(over => over.number === selected) || visible.at(-1)
  const max = Math.max(1, ...visible.map(over => over.runs))
  return <section className="assistant-box over-chart">
    <h2><ChartColumn /> Runs by over</h2>
    {!current ? <p>The chart will start with the first delivery.</p> : <>
      <p>{totals.length > 10 ? 'Latest 10 overs. ' : ''}Select an over to review the deliveries.</p>
      <div className="over-bars">
        {visible.map(over =>
          <button key={over.number} type="button" aria-label={describeOver(over)}
            aria-pressed={over.number === current.number}
            onClick={() => setSelected(over.number === selected ? null : over.number)}>
            <b>{over.runs}</b>
            <span style={{ height: Math.max(4, 76 * over.runs / max) }} />
            <small>{over.number}</small>
          </button>)}
      </div>
      <div className="over-review">
        <strong>{describeOver(current)}</strong>
        {selected !== null && current.number !== visible.at(-1).number &&
          <button type="button" onClick={() => setSelected(null)}>Latest over</button>}
        <ol>
          {current.deliveries.map(ball => <li key={ball.version}>
            <b>{ball.label}</b><span>{ball.text}</span>
          </li>)}
        </ol>
      </div>
    </>}
  </section>
}

export default function MatchAssistant({ state, row, matchId, request }) {
  const [input, setInput] = useState('')
  const [question, setQuestion] = useState('')
  const [remote, setRemote] = useState(null)
  const [asking, setAsking] = useState(false)
  const insights = useMemo(() => analyse(state, row), [state, row])
  const microphone = useRef(null)
  const pendingAsk = useRef(null)
  const askSeq = useRef(0)
  const [listening, setListening] = useState(false)
  const [speechError, setSpeechError] = useState('')
  useEffect(() => () => {
    const current = microphone.current
    microphone.current = null
    current?.abort()
    pendingAsk.current?.abort()
  }, [])

  function resetQuestion() {
    askSeq.current++
    pendingAsk.current?.abort()
    pendingAsk.current = null
    setAsking(false)
    setRemote(null)
    setQuestion('')
  }

  function ask(text) {
    const clean = text.trim()
    if (!clean) return
    askSeq.current++
    const seq = askSeq.current
    pendingAsk.current?.abort()
    pendingAsk.current = null
    setQuestion(clean)
    setInput('')
    setRemote(null)
    const local = insights.explain(clean)
    if (local.kind !== 'unclassified' || !request || !matchId) {
      setAsking(false)
      return
    }
    const controller = new AbortController()
    pendingAsk.current = controller
    setAsking(true)
    request('matches/' + matchId + '/ask', {
      method: 'POST',
      signal: controller.signal,
      body: JSON.stringify({ question: clean, innings: row.number }),
    }).then(data => {
      if (controller.signal.aborted || askSeq.current !== seq) return
      setRemote({
        text: data.answer,
        status: data.status || (data.answer?.includes('Try a suggestion') ? 'unsupported' : 'answered'),
        source: data.source || 'local',
      })
    }).catch(err => {
      if (controller.signal.aborted || askSeq.current !== seq) return
      setRemote({
        text: err.status ? err.message : 'The AI service could not be reached right now. Try a suggested cricket question or a player’s full name.',
        status: 'unavailable',
        source: 'local',
      })
    }).finally(() => {
      if (askSeq.current === seq) {
        pendingAsk.current = null
        setAsking(false)
      }
    })
  }

  function listen() {
    if (microphone.current) {
      microphone.current.abort()
      return
    }
    setSpeechError('')
    try {
      const mic = new Recognition()
      microphone.current = mic
      mic.lang = 'en-IN'
      mic.onresult = event => {
        const text = event.results[0][0].transcript.trim()
        if (microphone.current === mic && text && text.length <= 180) ask(text)
      }
      mic.onerror = event => {
        if (event.error !== 'aborted') setSpeechError('Voice input unavailable. Type your question or try again.')
      }
      mic.onend = () => {
        if (microphone.current === mic) {
          microphone.current = null
          setListening(false)
        }
      }
      mic.start()
      setListening(true)
    } catch {
      microphone.current = null
      setSpeechError('Could not start the microphone. Type your question instead.')
    }
  }

  return <div className="match-assistant">
    <section className="assistant-box">
      <h2><Sparkles /> Ask Krikbuzz</h2>
      <p>Ask about innings {row.number} or enter a player’s full name.</p>
      <form onSubmit={event => { event.preventDefault(); ask(input) }}>
        <input aria-label="Match question" placeholder="Who scored the most runs?" maxLength={180}
          value={input} onChange={event => setInput(event.target.value)} autoComplete="off" />
        {Recognition && <button type="button" aria-label={listening ? 'Cancel recording' : 'Ask by voice'}
          aria-pressed={listening} aria-describedby="voice-help" onClick={listen}><Mic /></button>}
        <button aria-label="Ask question" disabled={!input.trim()}><ArrowUp /></button>
      </form>
      {Recognition && <small id="voice-help">Your browser may send speech to its recognition service.</small>}
      {listening && <p role="status">Listening for your question…</p>}
      {speechError && <p role="alert">{speechError}</p>}
      <div className="suggestions">
        {[...suggestions, row.target ? 'Required run rate' : 'Run rate'].map(prompt =>
          <button key={prompt} type="button" aria-pressed={question === prompt}
            onClick={() => ask(prompt)}>{prompt}</button>)}
      </div>
      {(() => {
        const local = question ? insights.explain(question) : null
        const resolved = !question ? { text: insights.recap, badge: 'Grounded recap', status: 'answered' }
          : local.kind !== 'unclassified' ? {
            text: local.text,
            status: local.kind === 'matched' ? 'answered' : 'unsupported',
            badge: local.kind === 'matched' ? 'Local stats' : 'Unsupported question',
          }
          : asking ? { text: 'Checking match details…', status: 'loading', badge: 'Checking' }
          : remote ? {
            text: remote.text,
            status: remote.status,
            badge: remote.status === 'unavailable' ? 'AI service unavailable'
              : remote.status === 'unsupported' ? 'Unsupported question'
              : remote.source === 'gemini' ? 'Gemini fallback' : 'Grounded answer',
          }
          : { text: local.text, status: 'unsupported', badge: 'Unsupported question' }
        return <div className={'assistant-answer ' + resolved.status} aria-live="polite" aria-atomic="true">
          <div className="assistant-head">
            <strong>{question || 'Innings recap'}</strong>
            <span className={'answer-badge ' + resolved.status}>{resolved.badge}</span>
          </div>
          <p>{resolved.text}</p>
          {question && <button onClick={resetQuestion}>Back to recap</button>}
        </div>
      })()}
      <small>Local AI matches English questions to scorecard stats first; unmatched match questions check the optional server assistant when available.</small>
      {insights.highlights.length > 0 && <div className="over-review highlights">
        <strong>Innings highlights</strong>
        <ol>{insights.highlights.map(ball => <li key={ball.version}>
          <b>{ball.label}</b>
          <div>
            <em className="highlight-reason">{highlightReason(ball, !!row.end && ball === row.deliveries[0])}</em>
            <span>{ball.text}</span>
          </div>
        </li>)}</ol>
      </div>}
    </section>
    <OverChart totals={insights.totals} />
  </div>
}
