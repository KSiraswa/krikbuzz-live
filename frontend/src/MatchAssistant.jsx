import { useMemo, useState } from 'react'
import { ArrowUp, ChartColumn, Sparkles } from 'lucide-react'
import { analyse, describeOver } from './matchInsights'
import './assistant.css'

const suggestions = ['Match summary', 'Top scorer', 'Best bowler', 'Last wicket', 'Biggest over', 'Extras', 'Boundaries']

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

export default function MatchAssistant({ state, row }) {
  const [input, setInput] = useState('')
  const [question, setQuestion] = useState('')
  const insights = useMemo(() => analyse(state, row), [state, row])

  function ask(text) {
    setQuestion(text.trim())
    setInput('')
  }

  return <div className="match-assistant">
    <section className="assistant-box">
      <h2><Sparkles /> Ask Krikbuzz</h2>
      <p>Ask about innings {row.number} or enter a player’s full name.</p>
      <form onSubmit={event => { event.preventDefault(); ask(input) }}>
        <input aria-label="Match question" placeholder="Who scored the most runs?" maxLength={180}
          value={input} onChange={event => setInput(event.target.value)} autoComplete="off" />
        <button aria-label="Ask question" disabled={!input.trim()}><ArrowUp /></button>
      </form>
      <div className="suggestions">
        {[...suggestions, row.target ? 'Required run rate' : 'Run rate'].map(prompt =>
          <button key={prompt} type="button" aria-pressed={question === prompt}
            onClick={() => ask(prompt)}>{prompt}</button>)}
      </div>
      <div className="assistant-answer" aria-live="polite" aria-atomic="true">
        <strong>{question || 'Innings recap'}</strong>
        <p>{question ? insights.answer(question) : insights.recap}</p>
        {question && <button onClick={() => setQuestion('')}>Back to recap</button>}
      </div>
      <small>Questions stay in this browser. The local model matches English questions to scorecard stats. Answers update with play.</small>
      {insights.highlights.length > 0 && <div className="over-review highlights">
        <strong>Innings highlights</strong>
        <ol>{insights.highlights.map(ball => <li key={ball.version}>
          <b>{ball.label}</b><span>{ball.text}</span>
        </li>)}</ol>
      </div>}
    </section>
    <OverChart totals={insights.totals} />
  </div>
}
