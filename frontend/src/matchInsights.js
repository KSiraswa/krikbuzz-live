import { classify, normalize } from './questionModel.js'

const count = (n, noun, plural = noun + 's') => n + ' ' + (n === 1 ? noun : plural)
const overs = balls => Math.floor(balls / 6) + '.' + balls % 6
const rate = (runs, balls) => (6 * runs / balls).toFixed(2)
const score = row => row.runs + '/' + row.wickets
const join = names => new Intl.ListFormat('en').format(names)

// Reports contain only active deliveries, newest first, including illegal balls.
export function overTotals(deliveries) {
  const totals = []
  for (let i = deliveries.length - 1; i >= 0; i--) {
    const delivery = deliveries[i]
    if (totals.at(-1)?.number !== delivery.over) {
      totals.push({ number: delivery.over, runs: 0, wickets: 0, balls: 0, deliveries: [] })
    }
    const over = totals.at(-1)
    over.runs += delivery.total
    if (delivery.legal) over.balls++
    if (delivery.wicket) over.wickets++
    over.deliveries.push(delivery)
  }
  return totals
}

export function describeOver(over) {
  if (!over) return 'Waiting for the first delivery.'
  return 'Over ' + over.number + ' · ' + count(over.runs, 'run') + ', ' +
    count(over.wickets, 'wicket') + ' from ' + count(over.balls, 'legal ball') + '.'
}

function leaders(stats, metric, names) {
  const max = Math.max(0, ...Object.values(stats).map(metric))
  const players = Object.keys(stats).filter(id => metric(stats[id]) === max)
  return { max, tied: players.length > 1, players: join(players.map(id => names.get(id))) }
}

function chase(state, row, side) {
  const active = !row.end && state.status === 'LIVE'
  const left = state.overLimit ? state.overLimit * 6 - row.balls : null
  if (!row.target) {
    const remaining = active && left !== null ? ' ' + count(left, 'ball') + ' left.' : ''
    if (state.format !== 'TEST' && row.number === 1 && row.end && !state.result) {
      return 'The target is ' + (row.runs + 1) + '.'
    }
    return 'No target for this innings.' + remaining
  }
  if (!active) return 'The target was ' + row.target + '. ' + (state.result || row.end)
  const needed = row.target - row.runs
  const pace = left > 0 ? ' from ' + count(left, 'ball') + '. Required rate ' + rate(needed, left) : ''
  return 'Target ' + row.target + '. ' + side + ' need ' + count(needed, 'run') + pace + '.'
}

const batMetrics = new Set(['runs', 'balls', 'fours', '4s', 'sixes', '6s', 'boundaries', 'strike rate', 'sr', 'dismissal', 'batting'])
const bowlMetrics = new Set(['wickets', 'economy', 'economy rate', 'econ', 'overs', 'maidens', 'dots', 'bowling'])
const genericSubjects = new Set([
  'the', 'this', 'that', 'these', 'those', 'their', 'our', 'my', 'they', 'them', 'we', 'us', 'it',
  'someone', 'anyone', 'somebody', 'anybody', 'everyone', 'nobody',
  'team', 'the team', 'this team', 'batting team', 'bowling team', 'either team', 'both teams',
  'side', 'innings', 'this innings', 'match', 'this match', 'game', 'current', 'total', 'required',
  'last', 'latest', 'first', 'best', 'top', 'most', 'all', 'overall', 'powerplay', 'today',
])

const metricStop = new Set(['runs', 'balls', 'fours', 'sixes', 'boundaries', 'wickets', 'overs', 'maidens', 'dots', 'figures', 'stats', 'batting', 'bowling', 'score', 'dismissal', 'status', 'out', 'not'])

function matchPlayers(candidate, players) {
  const full = players.filter(p => normalize(p.name) === candidate)
  if (full.length) return full
  if (!candidate || candidate.includes(' ') || metricStop.has(candidate) || genericSubjects.has(candidate)) return []
  return players.filter(p => normalize(p.name).split(' ').includes(candidate))
}

function formatBat(player, bat) {
  const sr = bat.balls ? (bat.runs * 100 / bat.balls).toFixed(2) : '0.00'
  return player.name + ' scored ' + count(bat.runs, 'run') + ' from ' + count(bat.balls, 'ball') +
    ' (strike rate ' + sr + '), with ' + count(bat.fours, 'four') + ' and ' +
    count(bat.sixes, 'six', 'sixes') + ' (' + (bat.dismissal || 'not out') + ').'
}

function formatBowl(player, bowl) {
  const econ = bowl.balls ? (bowl.runs * 6 / bowl.balls).toFixed(2) : '0.00'
  const extra = []
  if (bowl.maidens) extra.push(count(bowl.maidens, 'maiden'))
  if (bowl.dots) extra.push(count(bowl.dots, 'dot'))
  return player.name + ' took ' + count(bowl.wickets, 'wicket') + ' for ' + count(bowl.runs, 'run') +
    ' in ' + overs(bowl.balls) + ' overs (economy ' + econ +
    (extra.length ? ', ' + extra.join(', ') : '') + ').'
}

function playerFigures(player, row, metric = '') {
  const bat = row.batters[player.id]
  const bowl = row.bowlers[player.id]
  if (bat && bowl) {
    if (batMetrics.has(metric)) return formatBat(player, bat)
    if (bowlMetrics.has(metric)) return formatBowl(player, bowl)
    return formatBat(player, bat) + ' ' + formatBowl(player, bowl)
  }
  if (bat) return formatBat(player, bat)
  if (bowl) return formatBowl(player, bowl)
  return player.name + ' has no batting or bowling figures in this innings.'
}

function extractPlayerQuery(question, text, players) {
  const metricList = 'runs|balls|fours|4s|sixes|6s|boundaries|wickets|strike rate|sr|economy rate|economy|econ|overs|maidens|dots|figures|stats|batting|bowling|score|dismissal|status'
  const didPattern = new RegExp('^how many (' + metricList + ') (?:did|has|have) (.+?) (?:hit|scored?|made?|make|taken?|take|bowled?|bowl|conceded?|concede|faced?|face|played?|play|had|have)$')
  const ofPattern = new RegExp('^(?:what (?:is|are|was|were) |show |give me |tell me |get )?(?:the )?(' + metricList + ') (?:for|of|by) (.+)$')
  const tailPattern = new RegExp('^(?:what (?:is|are|was|were) |show |give me |tell me |get )?(.+?) (' + metricList + ')$')
  const boolPattern = /^(?:(?:did|has|have) (.+?) (?:bat(?:ted)?|bowl(?:ed)?|get out|got out|score(?:d)?|take a wicket|taken a wicket)|how (?:did|has|have) (.+?) (?:play(?:ed)?|bat(?:ted)?|bowl(?:ed)?|do|done|perform(?:ed)?)|is (.+?) (?:out|not out|batting|bowling)|tell me about (.+))$/

  let match = didPattern.exec(text)
  if (match && !genericSubjects.has(match[2])) return { name: match[2], metric: match[1] }
  match = ofPattern.exec(text)
  if (match && !genericSubjects.has(match[2])) return { name: match[2], metric: match[1] }
  match = boolPattern.exec(text)
  if (match) {
    const candidate = match[1] || match[2] || match[3] || match[4]
    if (!genericSubjects.has(candidate)) return { name: candidate, metric: '' }
  }
  const hasPossessive = /['’]s\b/i.test(question)
  match = tailPattern.exec(text)
  if (match && !/^(?:who|which|how|when|where|why)\b/.test(text) && !genericSubjects.has(match[1])) {
    const directMatches = matchPlayers(match[1], players)
    if (hasPossessive || directMatches.length) {
      return { name: match[1], metric: match[2], ...(directMatches.length && { directMatches }) }
    }
  }
  const fullNameHit = players.filter(p => text === normalize(p.name) ||
    new RegExp('\\b' + normalize(p.name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b').test(text))
  if (fullNameHit.length) return { name: normalize(fullNameHit[0].name), metric: '', directMatches: fullNameHit }
  const directTokenMatches = matchPlayers(text, players)
  if (directTokenMatches.length) return { name: text, metric: '', directMatches: directTokenMatches }
  return null
}

export function highlightReason(ball, final) {
  if (final) return 'Innings finisher'
  if (ball.wicket && ball.total >= 2) return 'Wicket & runs'
  if (ball.wicket) return 'Key wicket'
  if (ball.boundary && ball.total >= 6) return 'Maximum (6)'
  if (ball.boundary) return 'Boundary (4)'
  if (ball.total >= 3) return 'Big running (' + ball.total + ')'
  return 'Innings moment'
}

// Hand-labelled examples for a small local nearest-neighbour ranker.
// Columns: total, boundary, wicket, final delivery, editorial importance.
const examples = [
  [0, 0, 0, 0, 0], [1, 0, 0, 0, 1], [3, 0, 0, 0, 2], [5, 0, 0, 0, 3],
  [4, 1, 0, 0, 5], [6, 1, 0, 0, 7], [0, 0, 1, 0, 8], [2, 0, 1, 0, 9],
  [0, 0, 0, 1, 10], [6, 1, 0, 1, 10], [0, 0, 1, 1, 10],
]

function importance(ball, final) {
  const neighbours = examples.map(([runs, boundary, wicket, last, score]) => {
    const distance = (ball.total - runs) ** 2 + 16 * (Number(!!ball.boundary) - boundary) ** 2 +
      64 * (Number(!!ball.wicket) - wicket) ** 2 + 144 * (Number(final) - last) ** 2
    return { score, weight: 1 / (1 + distance) }
  }).sort((a, b) => b.weight - a.weight).slice(0, 3)
  return neighbours.reduce((sum, n) => sum + n.weight * n.score, 0) /
    neighbours.reduce((sum, n) => sum + n.weight, 0)
}

function highlights(row) {
  return row.deliveries.map((ball, i) => ({ ball, rank: importance(ball, !!row.end && i === 0) }))
    .sort((a, b) => b.rank - a.rank).slice(0, 3).map(item => item.ball)
    .sort((a, b) => a.version - b.version)
}

export function analyse(state, row) {
  const players = state.teams.flatMap(team => team.players)
  const names = new Map(players.map(p => [p.id, p.name]))
  const team = id => state.teams.find(t => t.id === id).name
  const side = team(row.battingTeamId)
  const totals = overTotals(row.deliveries)
  const biggest = totals.reduce((best, over) => !best || over.runs > best.runs ? over : best, null)
  const batting = leaders(row.batters, b => b.runs, names)
  const bowling = leaders(row.bowlers, b => b.wickets, names)
  const top = batting.max ? batting.players + ' led the scoring with ' + batting.max + (batting.tied ? ' each.' : '.') : 'No runs off the bat yet.'
  const best = bowling.max ? bowling.players + ' led the bowling with ' + count(bowling.max, 'wicket') +
    (bowling.tied ? ' each.' : '.') : 'No wickets credited to a bowler yet.'
  const active = state.status === 'LIVE' && !row.end
  const scoreboard = side + ' ' + score(row) + ' after ' + overs(row.balls) + ' overs.'
  const target = chase(state, row, side)
  const recap = [scoreboard]
  if (row.balls && !row.end) recap.push('Run rate ' + rate(row.runs, row.balls) + '.')
  if (row.target || (state.status === 'BREAK' && state.format !== 'TEST')) recap.push(target)
  if (batting.max) recap.push(top)
  if (bowling.max) recap.push(best)
  const moments = highlights(row)
  if (row.end && moments.length) recap.push('Final delivery · ' + row.deliveries[0].text)
  if (!totals.length) recap.push('No deliveries recorded.')
  const last = row.falls.at(-1)
  const stand = row.runs - (last?.runs ?? 0)
  const boundaryLeaders = [
    ['boundaries', b => b.fours + b.sixes], ['fours', b => b.fours], ['sixes', b => b.sixes],
  ].map(([label, metric]) => {
    const leader = leaders(row.batters, metric, names)
    return leader.max ? 'Most ' + label + ' · ' + leader.players + ' (' + leader.max + (leader.tied ? ' each' : '') + ').' : ''
  }).filter(Boolean)
  const { wides, noBalls, byes, legByes } = row.extras
  const batters = Object.values(row.batters)
  const fours = batters.reduce((n, b) => n + b.fours, 0)
  const sixes = batters.reduce((n, b) => n + b.sixes, 0)
  const rateText = row.balls ? rate(row.runs, row.balls) + ' runs per over.' : 'No legal balls bowled yet.'
  const facts = {
    recap: [
      ...state.innings.map(inn => team(inn.battingTeamId) + ' ' + score(inn) + '.'),
      state.result || (state.status === 'BREAK' ? 'Innings break.' : 'Play is in progress.'),
      ...(row.balls && !row.end ? ['Run rate ' + rate(row.runs, row.balls) + '.'] : []),
      ...(row.target ? [target] : []),
      ...(batting.max ? [top] : []),
      ...(bowling.max ? [best] : []),
    ].join(' '),
    highlights: moments.map(ball =>
      (ball.label ? ball.label + ' · ' : '') + highlightReason(ball, !!row.end && ball === row.deliveries[0]) + ': ' + ball.text
    ).join(' ') || 'No deliveries recorded.',
    score: scoreboard,
    batting: top,
    bowling: best,
    rate: rateText,
    target,
    result: state.result || 'No final result yet. ' + (state.status === 'BREAK' ? 'Innings break.' : 'Play is in progress.'),
    recent: describeOver(totals.at(-1)),
    biggest: describeOver(biggest),
    delivery: row.deliveries[0]?.text || 'Waiting for the first delivery.',
    bigHits: boundaryLeaders.join(' ') || 'No boundaries yet.',
    stand: !active ? 'This innings has ended.' : row.strikerId && row.nonStrikerId ?
      names.get(row.strikerId) + ' and ' + names.get(row.nonStrikerId) + ' have added ' + count(stand, 'run') +
      ' together, including extras.' : 'Waiting for the next batter.',
    boundaries: count(fours, 'four') + ' and ' + count(sixes, 'six', 'sixes') + ' contributed ' +
      count(fours * 4 + sixes * 6, 'run') + '.',
    extras: count(wides + noBalls + byes + legByes, 'extra') + ' (' + wides + ' wd, ' + noBalls + ' nb, ' +
      byes + ' b, ' + legByes + ' lb).',
    wickets: count(row.wickets, 'wicket') + ' lost.' + (active ? ' ' + (10 - row.wickets) + ' in hand.' : '') +
      (last ? ' Last out · ' + names.get(last.playerId) + ', ' + row.batters[last.playerId].dismissal +
        ' at ' + score(last) + ' (' + last.label + ' ov).' : ''),
    crease: active ? 'On strike · ' + (names.get(row.strikerId) || 'Awaiting selection') +
      '. Non-striker · ' + (names.get(row.nonStrikerId) || 'Awaiting selection') +
      '. Bowler · ' + (names.get(row.bowlerId) || 'Awaiting selection') + '.' : 'This innings has ended.',
  }
  function explain(question) {
    const text = normalize(question)
    const pq = extractPlayerQuery(question, text, players)
    if (pq && /^(?:a |the )?player$/.test(pq.name)) {
      return {
        kind: 'specify_player',
        text: 'Specify a player’s full name from the playing XI (for example, ask about a batter or bowler on the scorecard).',
      }
    }
    if (pq && !genericSubjects.has(pq.name)) {
      const matches = pq.directMatches || matchPlayers(pq.name, players)
      if (matches.length > 1) {
        return {
          kind: 'ambiguous_player',
          text: 'More than one player matches that name (' + join(matches.map(m => m.name)) + '). Enter the player’s full name.',
        }
      }
      if (matches.length) return { kind: 'matched', text: playerFigures(matches[0], row, pq.metric) }
      return {
        kind: 'absent_player',
        text: 'No matching player in these teams. Try a suggestion or enter a player’s full name.',
      }
    }
    const topic = classify(question)
    if (topic && facts[topic]) return { kind: 'matched', text: facts[topic] }
    return {
      kind: 'unclassified',
      text: 'I couldn’t match that question. Try a suggestion or enter a player’s full name.',
    }
  }
  function answer(question) {
    return explain(question).text
  }
  return { totals, recap: recap.join(' '), highlights: moments, answer, explain }
}
