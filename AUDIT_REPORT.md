# Krikbuzz Live release audit

## Verdict

The production build works on one local Node.js instance. The original
release passed 41 tests but returned 400 for the demo and 404 for its balls,
chat, Ask and simulation routes. This revision implements those paths and
adds delivery replay, a scoring quiz, a leaderboard and local moderation.

The reference is the Step 8 text from the supplied “Observe only” conversation.
The original 20 screenshots, exact scoring guide and public judging environment
were unavailable. PASS describes observed behaviour in the stated environment.
PARTIAL indicates a substitute or incomplete coverage. The estimates are
engineering judgments, not official marks or a claim of competition compliance.

## Evidence

- Node.js 24 on Windows. `npm run build` generated Prisma Client and built the
  production frontend. `npm test` passed lint, 6 frontend tests, 37 backend
  tests and 4 production HTTP tests. Total 47 passed and zero failed.
- `npm run test:browser` ran Chrome against the built React site and Express
  with an isolated PostgreSQL-compatible PGlite database. It exercised
  registration, session guards, live delivery, undo, reload, logout, login,
  demo playback, escaped chat, quiz submission and phone-width layout.
- Additional local Chrome walkthroughs covered separate Admin and Fan
  sessions, lineups, toss, opening players, legal and illegal deliveries,
  undo, reconnect, all out, second innings, chase, final result and switching
  innings. The fan client observed 41 score notices. Keyboard chat submission,
  a correct quiz answer, mobile layout and the highlights list were checked.
- In `backend/test/room.test.js`, 50 concurrent loopback connections shared
  one valid Fan session. Three timed demo deliveries per client produced 150
  observations. The final run delivered 150/150 with no missing, duplicate
  or reordered sequences. The 95th percentile and maximum were both 71 ms
  from scheduled release to receipt. One client disconnected, missed at least
  two deliveries and replayed them before a new live delivery. This is a short
  local test, not a public load test with 50 independent accounts.
- Migration `20261227090000_match_room` added three tables and two indexes.
  Neon reported migrations current. A fresh service instance reconstructed
  the same stored demo ball. The new chat and quiz tables were readable.
  No production accounts, real fixtures or fan messages were used for tests.

## Requirements and status

| Item | Status | Evidence or limitation |
| --- | --- | --- |
| Health, signup, login, duplicate email, hash storage, Bearer JWT, role checks and logout | PASS | Auth suite and Chrome. Fan registration cannot set Admin permissions. |
| Match list, detail, score and report | PASS | Fixture and demo API tests. Admin edits and undo tested. |
| Balls since integer sequence | PASS | Demo and manual replay tests, including undo. Manual revisions can include non-delivery actions. |
| Admin simulation | PARTIAL | Demo advances with authenticated Admin POST. Fan receives 403. Manual fixtures intentionally use the existing scoring controls. |
| PostgreSQL persistence and looping live demo | PASS | Stored action recording, epoch and advance counter. Sequence continues through innings, results, loops and recreation of the service. Historical demo events are reconstructed rather than individually inserted. |
| Rate, overs, extras, wickets and transitions | PASS | Scoring unit tests, report tests, 131-delivery demo and manual two-innings browser run. |
| WebSocket contract, 50 connections, delivery within one second, replay | PASS | Local measurements above. Browser sends the token in its first frame. Non-browser clients can use Bearer headers. |
| Public WebSocket latency and sustained production load | NOT TESTED | No public deployment target connected. |
| Fan challenge and leaderboard | PARTIAL | A points-only cricket rules quiz uses the two named routes. Server validates answer choices, round closure, one entry and points. This is a different activity from predicting future match events. Original payloads and grading rules remain unverified. |
| Fan chat | PASS | Authenticated scoped broadcast, stored latest 50 messages, isolated second fixture, rolling five accepted messages per account in ten seconds, 429 on sixth, 422 on tested abuse and escaped markup in Chrome. |
| Moderation quality across languages | PARTIAL | Local naive Bayes and explicit rules. No independent multilingual evaluation. |
| One grounded line per delivery | PARTIAL | All demo deliveries have text. A nearest-example classifier selects the emphasis, with factual templates. No external generative model. Manual score commits do not call an inference provider. |
| Ask the Match | PASS | Shared local intent classifier, scorecard-derived answers, unsupported question and malformed input tests. Accuracy outside supported topics is unmeasured. |
| External AI outage handling | NOT TESTED | No external AI provider is configured or required. |
| Production build, lint, API contracts, unit and integration tests | PASS | Commands and totals above. |
| Responsive layout, keyboard and accessibility | PARTIAL | Chrome desktop and 320/360 px layouts, keyboard submission, labelled inputs and live regions. No screen reader or full accessibility audit. |
| Error, loading and empty states | PARTIAL | Readiness outage, access guards, validation and empty innings covered. No comprehensive cross-browser visual review. |
| Environment, documentation and Git | PASS | Environment file ignored. README and backend guide describe setup, API and AI behaviour. Source and lockfiles tracked separately from generated builds. |
| Three innings highlights | PARTIAL | UI extracts up to three distinct stored moments using commentary, wickets, boundaries and the decisive ball. Tested corrected and short innings. No generative summary service. |
| Redis across instances, push notifications, offline PWA and voice questions | FAIL | Optional features absent. Use a single application instance. |

## Estimated marks

| Category | Conservative estimate |
| --- | ---: |
| Authentication | 10 / 10 |
| Feed and persistence | 10 / 12 |
| Real-time communication | 17 / 20 |
| Fan challenge | 3 / 15 |
| Chat | 8 / 10 |
| AI | 10 / 18 |
| Engineering and product | 12 / 15 |
| Core total | 70 / 100 |
| Bonus | 0 / 30 confirmed |

The challenge estimate credits only the tested entry and ranking mechanics.
A strict contract grader could award zero for substitutes. There is no
verified bonus rubric, so the highlights have not been assigned bonus marks.

## Remaining work in priority order

1. Compare the challenge payloads, AI requirements and UI with the official
   competition screenshots or rulebook. The checklist alone does not specify
   the full contract. Confirm whether the local models qualify.
2. Connect one approved host, configure production secrets privately and
   test the actual HTTPS and WSS address. Measure latency again with separate
   accounts before claiming public performance.
3. Evaluate chat moderation with diverse examples and test with a screen
   reader. Add a shared event bus before running multiple instances.
4. Review remaining optional features against the official bonus rubric.
