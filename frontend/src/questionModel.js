// Labelled examples for a small, local nearest-neighbour intent classifier.
// The model selects a topic only. All figures come from the match report.
const examples = {
  recap: [
    'give me a recap', 'summarise the match', 'summary', 'summarize this game', 'what happened',
    'catch me up', 'match update', 'story so far', 'innings summary',
    'match summary', 'innings recap', 'overview of the innings', 'summarize the innings',
    'match recap', 'innings overview',
  ],
  highlights: [
    'highlights', 'show highlights', 'top three highlights', 'top 3 highlights',
    'key highlights', 'match highlights', 'innings highlights', 'best moments', 'key moments',
  ],
  score: [
    'score', 'current score', 'score so far', 'how many runs', 'total runs scored',
    'scoreboard', 'runs and wickets', 'overs played', 'how are they doing',
    'team score', 'innings score', 'what is the score', 'total score', 'scorecard',
    'how many runs did they score', 'runs did they score',
  ],
  rate: [
    'run rate', 'current run rate', 'how fast are they scoring', 'runs per over',
    'scoring rate', 'crr', 'how fast are they batting', 'current scoring rate',
    'what is the run rate', 'scoring rate now',
  ],
  target: [
    'what is the target', 'how many more runs are needed', 'runs to win', 'what do they need to win',
    'chase', 'required run rate', 'runs needed', 'balls left', 'overs remaining',
    'how many balls are left', 'rrr', 'how many runs do we need', 'how much do they need',
    'how many more balls remain', 'needed off remaining balls', 'how is the chase going',
    'runs remaining', 'overs left', 'balls remaining', 'how many runs needed', 'runs required', 'required rate',
  ],
  batting: [
    'who is the top scorer', 'top batter', 'best batsman', 'who has scored the most runs',
    'highest individual score', 'highest score', 'leading run scorer', 'batting leaders',
    'who made the most runs', 'most runs', 'leading with the bat', 'which batsman scored the highest runs',
    'highest scorer', 'who batted best', 'best batting', 'top run scorer', 'highest run scorer',
    'leading batter', 'who has the most runs',
  ],
  bowling: [
    'best bowler', 'bowling leaders', 'who took the most wickets', 'top wicket taker',
    'leading bowler', 'most wickets', 'bowling figures', 'who bowled best',
    'best bowling', 'highest wicket taker', 'leading wicket taker', 'most wickets taken',
    'who took most wickets', 'best bowler figures',
  ],
  crease: [
    'who is batting', 'batters at the crease', 'who is on strike', 'striker',
    'who is bowling now', 'current batters', 'current bowler', 'non striker',
    'who is at the crease', 'who is facing',
  ],
  boundaries: [
    'how many boundaries', 'boundary count', 'fours', 'sixes', '4s and 6s',
    'how many sixes were hit', 'number of fours', 'runs from boundaries',
    'how many fours', 'how many sixes', 'total boundaries', 'fours and sixes',
  ],
  bigHits: [
    'who hit the most sixes', 'most fours', 'most boundaries', 'most 6s', 'most 4s',
    'who hit the most fours', 'who hit the most boundaries',
  ],
  stand: [
    'partnership', 'current partnership', 'how many runs together', 'runs scored together',
    'how many runs did they score together', 'partnership runs', 'current stand',
    'batting partnership', 'current batting partnership', 'runs in this partnership',
  ],
  extras: [
    'extras', 'wide balls', 'wides', 'how many no balls', 'byes', 'leg byes',
    'extra runs conceded', 'how many extras', 'how many wides', 'wides and no balls',
    'how many extras conceded', 'total extras', 'wide and no ball runs',
  ],
  wickets: [
    'last wicket', 'who took the last wicket', 'who got out', 'latest dismissal',
    'wickets lost', 'how many wickets fell', 'fall of wickets', 'who was dismissed last',
    'wickets', 'wickets fallen', 'wickets left', 'wickets remaining', 'wickets in hand',
    'who got dismissed', 'last dismissal', 'who fell last',
  ],
  biggest: [
    'most expensive over', 'highest scoring over', 'which over had the most runs',
    'biggest over', 'best over for batting', 'most runs in one over', 'highest over',
  ],
  recent: [
    'what happened in the last over', 'last over', 'this over', 'recent over',
    'current over', 'latest over', 'previous over', 'runs in the last over',
  ],
  delivery: [
    'last ball', 'what happened on the last delivery', 'latest delivery',
    'most recent ball', 'previous ball', 'last delivery', 'previous delivery', 'what happened last ball',
  ],
  result: [
    'who won', 'winner', 'what was the result', 'winning margin', 'final result',
    'who won the match', 'is the game over', 'match result', 'final outcome', 'who is winning',
  ],
}

// Conversational and voice-filler words that carry no domain mismatch risk.
// Keep time/entity/unsupported words (e.g. yesterday, tomorrow, will, first, coach) out of this set.
const stop = new Set((
  'a about all an and any are around as at be been being both but by can could cricbuzz did do does doing ' +
  'for from get give going has have having he hello hey hi how i in into is it its just know krikbuzz let ' +
  'me my now of ok okay on or our please really right show so some still tell than that the ' +
  'their them there these they this those to today uh um up us very was we well were what when where ' +
  'which who whom whose with you your many much currently taken team teams side sides innings inning player players'
).split(' '))

const synonyms = new Map([
  ['batsman', 'batter'],
  ['batsmen', 'batter'],
  ['batters', 'batter'],
  ['bowlers', 'bowler'],
  ['concede', 'conceded'],
  ['summarise', 'summary'],
  ['summarize', 'summary'],
  ['summarised', 'summary'],
  ['summarized', 'summary'],
])

export function normalize(text) {
  return text.normalize('NFKC').toLowerCase()
    .replace(/\b(what|who|how|it|that|there|where)['’]s\b/g, '$1 is')
    .replace(/\b(they|we|you)['’]re\b/g, '$1 are')
    .replace(/['’]s\b/g, '')
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ')
    .trim()
}

function features(text) {
  const words = normalize(text).split(' ')
    .map(word => synonyms.get(word) || word)
    .filter(word => word && !stop.has(word))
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
    if (norm) for (const [term, value] of weights) weights.set(term, value / norm)
    return weights
  }

  const model = samples.map(({ topic, terms }) => ({ topic, weights: vector(terms) }))
  return text => {
    const terms = features(text)
    const words = terms.filter(term => !term.includes(' '))
    // Reject questions with unrecognized content words so unsupported entities or topics fail cleanly.
    if (!words.length || words.some(word => !frequency.has(word))) return null
    const query = vector(terms)
    const scores = new Map()
    for (const { topic, weights } of model) {
      let similarity = 0
      for (const [term, weight] of weights) similarity += weight * (query.get(term) ?? 0)
      scores.set(topic, Math.max(scores.get(topic) ?? 0, similarity))
    }
    const [[topic, best], [, next]] = [...scores].sort((a, b) => b[1] - a[1])
    // Decline weak or ambiguous matches instead of picking the first topic.
    return best >= 0.45 && best - next >= 0.05 ? topic : null
  }
}

export const classify = train(examples)
