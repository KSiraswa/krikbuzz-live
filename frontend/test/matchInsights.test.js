import test from 'node:test'
import assert from 'node:assert/strict'
import { classify } from '../src/questionModel.js'
import { analyse, highlightReason, overTotals } from '../src/matchInsights.js'

function fixture() {
  const row = {
    number: 1, battingTeamId: 'a', strikerId: 'one', nonStrikerId: 'two', bowlerId: 'five',
    runs: 12, wickets: 1, balls: 3, target: null, end: null,
    batters: {
      one: { runs: 4, balls: 1, fours: 1, sixes: 0 },
      two: { runs: 6, balls: 2, fours: 0, sixes: 1 },
      three: { runs: 0, balls: 1, fours: 0, sixes: 0, dismissal: 'bowled b Jo Ray' },
    },
    bowlers: { five: { runs: 12, wickets: 1, balls: 3 } },
    falls: [{ playerId: 'three', runs: 6, wickets: 1, label: '0.2' }],
    extras: { wides: 1, noBalls: 1, byes: 0, legByes: 0 },
    deliveries: [
      { over: 1, legal: true, total: 6, text: 'Jo Ray to Amir Singh, SIX.' },
      { over: 1, legal: false, total: 1 },
      { over: 1, legal: true, total: 0, wicket: 'BOWLED' },
      { over: 1, legal: true, total: 4 },
      { over: 1, legal: false, total: 1 },
    ],
  }
  const state = {
    status: 'LIVE', result: null, format: 'T20', overLimit: 20, innings: [row],
    teams: [
      { id: 'a', name: 'Kites', players: [
        { id: 'one', name: 'Dev Roy' }, { id: 'two', name: 'Amir Singh' }, { id: 'three', name: 'Lin Kim' },
      ] },
      { id: 'b', name: 'Rovers', players: [{ id: 'five', name: 'Jo Ray' }, { id: 'six', name: 'Pat Lee' }] },
    ],
  }
  return { state, row }
}

test('classifies paraphrases, disambiguates topics and declines unsupported requests', () => {
  const cases = {
    'Can you tell me who has taken most wickets?': 'bowling',
    'who got out last?': 'wickets',
    'Who scored the most runs?': 'batting',
    'how many fours and sixes?': 'boundaries',
    'what is the required rate?': 'target',
    'how many runs were scored in the last over?': 'recent',
    'which was the biggest over?': 'biggest',
    'What is the run rate now?': 'rate',
    'Who is batting right now?': 'crease',
    'What is our target?': 'target',
    '': null, 'What is the weather?': null, 'Write me a script': null, 'Who will win tomorrow?': null,
  }
  for (const [question, expected] of Object.entries(cases)) assert.equal(classify(question), expected, question)
})

test('suggestions and player queries use recorded figures', () => {
  const { state, row } = fixture()
  const { answer, recap } = analyse(state, row)
  assert.match(recap, /Kites 12\/1 after 0.3/)
  assert.match(answer('Match summary'), /Kites 12\/1/)
  assert.match(answer('Top scorer'), /Amir Singh.*6/)
  assert.match(answer('Best bowler'), /Jo Ray.*1 wicket/)
  assert.match(answer('Last wicket'), /Lin Kim, bowled b Jo Ray at 6\/1/)
  assert.match(answer('Extras'), /2 extras/)
  assert.match(answer('Boundaries'), /1 four and 1 six contributed 10 runs/)
  assert.match(answer('Run rate'), /24.00 runs per over/)
  assert.match(answer('Partnership'), /6 runs together/)
  assert.match(answer('Most sixes'), /Most sixes · Amir Singh/)
  assert.match(answer('  DEV roy '), /4 runs from 1 ball/)
  assert.match(answer('Jo Ray'), /1 wicket for 12 runs/)
  assert.match(answer('Pat Lee'), /no batting or bowling figures/)
  assert.match(answer('What is the latest delivery?'), /SIX/)
  assert.match(answer('who is the coach?'), /Try a suggestion/)
  assert.match(answer('How many sixes did Sachin hit?'), /Try a suggestion/)
  assert.match(answer('How many sixes did Amir Singh hit?'), /Amir Singh.*1 six/)
  assert.match(answer("What is Amir Singh's strike rate?"), /strike rate 300\.00/)
  assert.match(answer("What is Jo Ray's economy?"), /economy 24\.00/)
  assert.match(answer('What is their team score right now?'), /Kites 12\/1/)
  assert.match(answer('Hey Krikbuzz what is the innings summary?'), /Kites 12\/1/)
  assert.match(answer('Who scored the most runs?'), /Amir Singh led the scoring with 6/)
  assert.match(answer('Who hit the most sixes?'), /Most sixes · Amir Singh/)
  assert.match(answer('Which player scored the most runs?'), /Amir Singh led the scoring with 6/)
  assert.match(answer('How many runs did they concede in extras?'), /2 extras/)
  assert.match(answer('How many runs has Amir Singh scored?'), /Amir Singh scored 6 runs/)
  assert.match(answer('How many runs did Amir make?'), /Amir Singh scored 6 runs/)
  assert.match(answer('Tell me about Dev Roy'), /Dev Roy scored 4 runs/)
  assert.match(answer('What is the strike rate for Amir Singh?'), /strike rate 300\.00/)
  assert.match(answer('What was the run rate yesterday?'), /Try a suggestion/)
  assert.match(answer("What is Kohli's strike rate?"), /No matching player.*Try a suggestion/)
  assert.match(answer('How many runs has Sachin scored?'), /No matching player.*Try a suggestion/)
  assert.match(answer('Tell me about Virat Kohli'), /No matching player.*Try a suggestion/)
})

test('explain distinguishes matched, absent, ambiguous, specify-player and unclassified intents', () => {
  const { state, row } = fixture()
  state.teams[0].players.push({ id: 'four', name: 'Amir Khan' })
  const { explain } = analyse(state, row)
  assert.equal(explain('What is the score?').kind, 'matched')
  assert.equal(explain('How many sixes did Sachin hit?').kind, 'absent_player')
  assert.equal(explain("What is the player's strike rate?").kind, 'specify_player')
  assert.equal(explain('Weather in Spain?').kind, 'unclassified')
  const ambiguous = explain('How many runs did Amir score?')
  assert.equal(ambiguous.kind, 'ambiguous_player')
  assert.match(ambiguous.text, /More than one player.*Amir Singh and Amir Khan/)
  assert.equal(explain('Amir').kind, 'ambiguous_player')
  assert.equal(explain('Dev').kind, 'matched')
})

test('conversational and voice-transcribed cricket queries classify accurately', () => {
  const cases = {
    'Hey Krikbuzz what is the team score right now?': 'score',
    'What is their current run rate?': 'rate',
    'Were there any sixes hit?': 'boundaries',
    'How many wickets are left?': 'wickets',
    'Tell me the batting partnership': 'stand',
    'Who is on strike right now?': 'crease',
    'How many balls are remaining?': 'target',
    'What happened in the previous over?': 'recent',
    'Who bowled best?': 'bowling',
    'Innings summary please': 'recap',
    'Summarize the innings.': 'recap',
    'Show the top three highlights.': 'highlights',
    'How many runs did they score?': 'score',
  }
  for (const [question, expected] of Object.entries(cases)) {
    assert.equal(classify(question), expected, question)
  }
  assert.match(highlightReason({ wicket: 'BOWLED', total: 0 }, false), /wicket/i)
  assert.match(highlightReason({ boundary: true, total: 6 }, false), /Maximum/)
  assert.match(highlightReason({ total: 0 }, true), /finisher/i)
  const { answer } = analyse({
    status: 'LIVE', result: null, format: 'T20', overLimit: 20,
    teams: [
      { id: 'a', name: 'Kites', players: [{ id: 'one', name: 'Dev Roy' }] },
      { id: 'b', name: 'Rovers', players: [{ id: 'five', name: 'Jo Ray' }] },
    ],
    innings: [{
      number: 1, battingTeamId: 'a', bowlingTeamId: 'b', runs: 10, wickets: 1, balls: 6, target: null, end: null,
      batters: { one: { runs: 10, balls: 6, fours: 1, sixes: 1 } },
      bowlers: { five: { runs: 10, wickets: 1, balls: 6 } },
      falls: [], extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0 },
      deliveries: [{ version: 2, over: 1, label: '0.6', total: 6, boundary: true, text: 'Jo Ray to Dev Roy, SIX.' }],
    }],
  }, {
    number: 1, battingTeamId: 'a', bowlingTeamId: 'b', runs: 10, wickets: 1, balls: 6, target: null, end: null,
    batters: { one: { runs: 10, balls: 6, fours: 1, sixes: 1 } },
    bowlers: { five: { runs: 10, wickets: 1, balls: 6 } },
    falls: [], extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0 },
    deliveries: [{ version: 2, over: 1, label: '0.6', total: 6, boundary: true, text: 'Jo Ray to Dev Roy, SIX.' }],
  })
  assert.match(answer('Show the top three highlights.'), /Maximum \(6\).*SIX/)
  assert.match(answer("What is the player's strike rate?"), /full name/i)
})

test('over totals include illegal deliveries without counting extra legal balls', () => {
  const { row, state } = fixture()
  row.deliveries.unshift({ over: 2, legal: false, total: 2 })
  const [first, second] = overTotals(row.deliveries)
  assert.equal(first.runs, 12)
  assert.equal(first.wickets, 1)
  assert.equal(first.balls, 3)
  assert.equal(first.deliveries.at(-1).text, row.deliveries[1].text)
  assert.equal(second.balls, 0)
  assert.equal(second.runs, 2)
  assert.match(analyse(state, row).answer('Biggest over'), /Over 1 · 12 runs/)
})

test('highlights use distinct stored deliveries and recalculate after a correction', () => {
  const { row, state } = fixture()
  row.deliveries.forEach((d, i) => { d.version = 5 - i; d.boundary = d.total >= 4 })
  assert.deepEqual(analyse(state, row).highlights.map(d => d.version), [2, 3, 5])
  row.deliveries = row.deliveries.slice(-2)
  assert.deepEqual(analyse(state, row).highlights.map(d => d.version), [1, 2])
})

test('innings summary includes the actual last delivery and three ranked highlights', () => {
  const { row, state } = fixture()
  row.deliveries.forEach((d, i) => { d.version = 5 - i; d.boundary = d.total >= 4 })
  row.deliveries.unshift({ version: 6, over: 1, total: 0, legal: true, text: 'Jo Ray to Dev Roy, no run.' })
  row.end = 'Overs complete'
  const { recap, highlights } = analyse(state, row)
  assert.deepEqual(highlights.map(d => d.version), [3, 5, 6])
  assert.ok(recap.includes(row.deliveries[0].text))
  assert.ok(highlights.every(ball => row.deliveries.includes(ball)))
})

test('chase, innings break, final result and Test matches handle different limits', () => {
  const { row, state } = fixture()
  row.end = 'All out'
  state.status = 'BREAK'
  assert.match(analyse(state, row).answer('Target'), /target is 13/)
  const chase = { ...row, end: null, number: 2, battingTeamId: 'b', target: 13 }
  state.innings.push(chase)
  state.status = 'LIVE'
  assert.match(analyse(state, chase).answer('Required run rate'), /1 run from 117 balls. Required rate 0.05/)
  state.format = 'TEST'
  state.overLimit = null
  assert.doesNotMatch(analyse(state, chase).answer('Target'), /balls|Required|NaN|Infinity/)
  state.status = 'FINISHED'
  state.result = 'Match drawn'
  assert.equal(analyse(state, chase).answer('Who won?'), 'Match drawn')
  assert.match(analyse(state, row).answer('Match summary'), /Kites 12\/1.*Rovers 12\/1.*Match drawn/)
  assert.doesNotMatch(analyse(state, chase).recap, /need/)
})

test('no deliveries, tied leaders, duplicate names and run outs are handled explicitly', () => {
  const { row, state } = fixture()
  row.batters.one.runs = 6
  row.batters.three.dismissal = 'run out'
  row.bowlers.five.wickets = 0
  assert.match(analyse(state, row).answer('Top scorer'), /Dev Roy and Amir Singh.*6 each/)
  assert.match(analyse(state, row).answer('Best bowler'), /No wickets credited/)
  state.teams[1].players[0].name = 'Dev Roy'
  assert.match(analyse(state, row).answer('Dev Roy'), /More than one/)
  Object.assign(row, { balls: 0, deliveries: [], batters: {}, bowlers: {}, runs: 0, falls: [], wickets: 0 })
  const { answer, recap } = analyse(state, row)
  assert.match(recap, /No deliveries/)
  assert.match(answer('Run rate'), /No legal balls/)
  assert.match(answer('Biggest over'), /Waiting/)
})
