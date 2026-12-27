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

function playerFigures(player, row) {
  const bat = row.batters[player.id]
  const bowl = row.bowlers[player.id]
  if (bat) {
    return player.name + ' scored ' + count(bat.runs, 'run') + ' from ' + count(bat.balls, 'ball') +
      ', with ' + count(bat.fours, 'four') + ' and ' + count(bat.sixes, 'six', 'sixes') +
      ' (' + (bat.dismissal || 'not out') + ').'
  }
  if (bowl) {
    return player.name + ' took ' + count(bowl.wickets, 'wicket') + ' for ' + count(bowl.runs, 'run') +
      ' in ' + overs(bowl.balls) + ' overs.'
  }
  return player.name + ' has no batting or bowling figures in this innings.'
}

// Extract up to three different moments from the same delivery commentary.
// Prefer the decisive ball, wickets and boundaries, then fill with recent play.
function highlights(row) {
  const deliveries = row.deliveries
  const selected = new Set()
  const take = ball => { if (ball && selected.size < 3) selected.add(ball) }
  if (row.end) take(deliveries[0])
  take(deliveries.find(d => d.wicket))
  take(deliveries.find(d => d.boundary && d.total >= 6))
  take(deliveries.find(d => d.boundary && !selected.has(d)))
  for (const ball of deliveries) {
    if (selected.size === 3) break
    take(ball)
  }
  return [...selected].sort((a, b) => a.version - b.version)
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
  if (row.target || (state.status === 'BREAK' && state.format !== 'TEST')) recap.push(target)
  if (batting.max) recap.push(top)
  if (bowling.max) recap.push(best)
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
    recap: [...state.innings.map(inn => team(inn.battingTeamId) + ' ' + score(inn) + '.'),
      state.result || (state.status === 'BREAK' ? 'Innings break.' : 'Play is in progress.')].join(' '),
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
  function answer(question) {
    const text = normalize(question)
    const matches = players.filter(player => normalize(player.name) === text)
    if (matches.length > 1) return 'More than one player has that name. Check the scorecard for both teams.'
    if (matches.length) return playerFigures(matches[0], row)
    return facts[classify(question)] || 'I couldn’t match that question. Try a suggestion or enter a player’s full name.'
  }
  return { totals, recap: recap.join(' '), highlights: highlights(row), answer }
}
