// Labelled examples for a small, local nearest-neighbour intent classifier.
// The model selects a topic only. All figures come from the match report.
const examples = {
  recap: ['give me a recap', 'summarise the match', 'summary', 'summarize this game', 'what happened', 'catch me up', 'highlights', 'match update', 'story so far'],
  score: ['score', 'current score', 'score so far', 'how many runs', 'total runs scored', 'scoreboard', 'runs and wickets', 'overs played', 'how are they doing'],
  rate: ['run rate', 'current run rate', 'how fast are they scoring', 'runs per over', 'scoring rate', 'crr'],
  target: ['what is the target', 'how many more runs are needed', 'runs to win', 'what do they need to win', 'chase', 'required run rate', 'runs needed', 'balls left', 'overs remaining', 'how many balls are left', 'rrr', 'how many runs do we need', 'how much do they need', 'how many more balls remain', 'needed off remaining balls'],
  batting: ['who is the top scorer', 'top batter', 'best batsman', 'who has scored the most runs', 'highest individual score', 'highest score', 'leading run scorer', 'batting leaders', 'who made the most runs', 'most runs', 'leading with the bat', 'which batsman scored the highest runs'],
  bowling: ['best bowler', 'bowling leaders', 'who took the most wickets', 'top wicket taker', 'leading bowler', 'most wickets', 'bowling figures'],
  crease: ['who is batting', 'batters at the crease', 'who is on strike', 'striker', 'who is bowling now', 'current batters', 'current bowler'],
  boundaries: ['how many boundaries', 'boundary count', 'fours', 'sixes', '4s and 6s', 'how many sixes were hit', 'number of fours', 'runs from boundaries'],
  bigHits: ['who hit the most sixes', 'most fours', 'most boundaries', 'most 6s', 'most 4s'],
  stand: ['partnership', 'current partnership', 'how many runs together', 'runs scored together', 'how many runs did they score together', 'partnership runs', 'current stand'],
  extras: ['extras', 'wide balls', 'wides', 'how many no balls', 'byes', 'leg byes', 'extra runs conceded'],
  wickets: ['last wicket', 'who took the last wicket', 'who got out', 'latest dismissal', 'wickets lost', 'how many wickets fell', 'fall of wickets', 'who was dismissed last', 'wickets', 'wickets fallen', 'wickets left'],
  biggest: ['most expensive over', 'highest scoring over', 'which over had the most runs', 'biggest over', 'best over for batting', 'most runs in one over'],
  recent: ['what happened in the last over', 'last over', 'this over', 'recent over', 'current over', 'latest over'],
  delivery: ['last ball', 'what happened on the last delivery', 'latest delivery', 'most recent ball'],
  result: ['who won', 'winner', 'what was the result', 'winning margin', 'final result', 'who won the match', 'is the game over'],
}

const stop = new Set('a an and are at by can did do does for from give has have how i in is me of on our please show tell that the they this to was were what which who with you many'.split(' '))

export function normalize(text) {
  return text.normalize('NFKC').toLowerCase().replace(/['’]s\b/g, '').replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ').trim()
}

function features(text) {
  const words = normalize(text).split(' ').filter(word => word && !stop.has(word))
  return [...words, ...words.slice(1).map((word, i) => words[i] + ' ' + word)]
}

function train(labels) {
  const samples = Object.entries(labels).flatMap(([topic, phrases]) =>
    phrases.map(phrase => ({ topic, terms: features(phrase) })))
  const frequency = new Map()
  for (const { terms } of samples) {
    for (const term of new Set(terms)) frequency.set(term, (frequency.get(term) ?? 0) + 1)
  }

  // TF-IDF weights reduce the influence of common words like "runs".
  function vector(terms) {
    const weights = new Map()
    for (const term of terms) {
      if (!frequency.has(term)) continue
      const idf = 1 + Math.log((samples.length + 1) / (frequency.get(term) + 1))
      weights.set(term, (weights.get(term) ?? 0) + idf)
    }
    const norm = Math.hypot(...weights.values())
    for (const [term, value] of weights) weights.set(term, value / norm)
    return weights
  }

  const model = samples.map(({ topic, terms }) => ({ topic, weights: vector(terms) }))
  return text => {
    const terms = features(text)
    const words = terms.filter(term => !term.includes(' '))
    if (!words.length || words.filter(word => frequency.has(word)).length < words.length * 0.6) return null
    const query = vector(terms)
    const scores = new Map()
    for (const { topic, weights } of model) {
      let similarity = 0
      for (const [term, weight] of weights) similarity += weight * (query.get(term) ?? 0)
      scores.set(topic, Math.max(scores.get(topic) ?? 0, similarity))
    }
    const [[topic, best], [, next]] = [...scores].sort((a, b) => b[1] - a[1])
    // Decline weak or ambiguous matches instead of picking the first topic.
    return best >= 0.52 && best - next >= 0.06 ? topic : null
  }
}

export const classify = train(examples)
