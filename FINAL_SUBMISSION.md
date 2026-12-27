# Krikbuzz Live · India AI Open Round 2

**[Open the app](https://krikbuzz-live-production-55d0c841.up.railway.app) · [GitHub repository](https://github.com/KSiraswa/krikbuzz-live) · [Judge walkthrough](AI_WALKTHROUGH.md)**

**Tested application commit** [`4434c919a2c5519ce6791f70f1ff63936d0e933e`](https://github.com/KSiraswa/krikbuzz-live/commit/4434c919a2c5519ce6791f70f1ff63936d0e933e). The [latest main revision](https://github.com/KSiraswa/krikbuzz-live/commits/main/) includes the final documentation and benchmark changes. The live `X-Release` header identifies the deployed revision.

## Project summary

A scorer records a cricket delivery once. Fans follow its effects on the live score, commentary, player figures and innings highlights. They can ask a question in English and check the response against the scorecard. When the scorer corrects a mistake, the app retains the event history and publishes a new revision. Fan chat, free predictions and a rules quiz share the match room.

**Try it in a minute.** Create a Fan account, open [Kochi Waves vs Jaipur Suns](https://krikbuzz-live-production-55d0c841.up.railway.app/matches/demo/live) and watch the score change. Choose **Ask AI** and try “How many runs did Ravi make?” Compare with **Scorecard**. Then ask “How many sixes did Sachin hit?” to see how the app handles a player outside the lineup. The looping match replays recorded actions every two seconds. Manual scoring is available in the [isolated rehearsal](AI_WALKTHROUGH.md#exact-rehearsal-and-backup).

## System design

```mermaid
flowchart LR
  UI["React 19 · Vite 8 · PWA"] <-->|HTTPS and WSS| API["Node 24 · Express 5 · ws"]
  UI --> Local["Player lookup · TF-IDF · summaries · k-NN"]
  API --> DB["Prisma 7 · Neon PostgreSQL"]
  API --> Models["Moderation · commentary"]
  API -.-> Gemini["Optional Gemini REST"]
  API -.-> Relay["Optional Redis relay"]
  API -.-> Push["Optional Web Push"]
```

- **AI** uses TF-IDF cosine matching, calculated statistics, one-neighbour commentary templates, weighted three-neighbour highlight ranking and multinomial Naive Bayes with chat rules. Browser speech recognition supplies optional transcription. See [the methods and limitations](AI_WALKTHROUGH.md).
- **Storage** uses seven PostgreSQL migrations covering users, sessions, teams, players, versioned setups, innings, score events, demo playback, chat, quiz entries and predictions. See [schema](backend/prisma/schema.prisma) and [architecture](ARCHITECTURE.md).
- **Security** includes bcrypt, signed sessions with server-side revocation, Fan/Admin checks, scoped WebSocket subscriptions, input validation, rate limits and production security headers. See [API documentation](API_DOCUMENTATION.md).
- **Operations** are covered in [README](README.md) and [deployment instructions](DEPLOYMENT.md). No credentials are needed in the repository.

## Verification

The build, lint and **71/71 automated tests** passed. Headless Chrome verified the Fan and Admin experiences, a two-browser scoring correction, chat, mobile layout, permission fallback, service worker and offline recovery. [The audit](AUDIT_REPORT.md) separates local checks from hosted observations.

| Run | Concurrent clients | Balls × clients | Received | Missing / duplicate / out of order | Median / P95 / max |
| --- | --- | --- | --- | --- | --- |
| Local, 50 distinct users | 50 | 10 × 50 | 500/500 | 0 / 0 / 0 | 80 / 118 / 119 ms from scheduled delivery |
| Railway, one Fan session | 50 | 10 × 50 | 500/500 | 0 / 0 / 0 | 253 / 259 / 287 ms ping round trip |

**Reconnect** succeeded on both runs. Local scheduled latency and hosted network round-trip time measure different things. Hosted fan-out spread from the first observed copy per ball was 2 / 11 / 27 ms (median / P95 / maximum).

The first hosted attempt stopped before measurement. The approved retry connected in groups of five. Both QA sessions were revoked. See the [timing caveat and replay evidence](AUDIT_REPORT.md#timing-and-recovery-details).

## Screenshots

| Source | Desktop | Mobile |
| --- | --- | --- |
| Public Railway login | [1366 × 800](screenshots/railway-login-desktop.png) | [390 × 844](screenshots/railway-login-mobile.png) |
| Local production build with fictional data | [Match centre](screenshots/01-match-centre-desktop.png) · [Manual scoring](screenshots/02-live-scoring-admin-desktop.png) · [Fan room](screenshots/03-demo-live-predictions-chat-desktop.png) | [Replay](screenshots/07-demo-live-mobile.png) |
| Local production build with fictional data | [Scorecard](screenshots/04-scorecard-desktop.png) · [Commentary](screenshots/05-commentary-desktop.png) · [Ask AI](screenshots/06-ask-ai-voice-highlights-desktop.png) | [Ask AI](screenshots/08-ask-ai-mobile.png) |

## Competition compliance matrix

The [organizer’s public Round 2 page](https://acciojob.com/aiopen) describes a working AI-first solution, project material, a live URL and a walkthrough. It lists 27 December for submission and walkthrough. The public examples do not establish the assigned cricket rubric. No separate track-specific requirements or scoring weights were verified.

| Public expectation | Evidence | Status |
| --- | --- | --- |
| Working solution with AI | Match assistant, highlight ranking, commentary and moderation with executable tests | Demonstrable |
| Repository or project document | Public GitHub repository and this package | Available |
| Live link | Railway app, health and database readiness | Available |
| Explain the build, AI use and failure handling | Three timed presentations, source references, transaction reproduction and 38 judge questions | Prepared for presenter |
| Actual submission and walkthrough | Participant portal | Pending |

## Limitations and final checklist

The public fixture is a replay. The two-team manual fixture is local only. Local model tests cover examples and cannot establish general accuracy. Gemini, production Redis, real microphone transcription and delivery to a physical push device remain unverified. Chrome installability was checked without installing the app on a user device.

- [x] Build, automated tests, browser checks, migration verification and release review
- [x] Publish the application and verify the hosted commit
- [x] Prepare the isolated T10 rehearsal, screenshots and judge guide
- [ ] For personal production Admin access, run `npm.cmd run admin:first --prefix backend` in a trusted root terminal, enter your registered email, type `GRANT` and refresh Account. This is separate from the Fan walkthrough.
- [ ] Review the signed-in participant portal for any additional deliverables and complete the walkthrough. Submit only with the participant’s explicit approval.
