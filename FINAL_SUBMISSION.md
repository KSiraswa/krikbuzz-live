# Krikbuzz Live · India AI Open Round 2

**[Open the app](https://krikbuzz-live-production-55d0c841.up.railway.app) · [GitHub repository](https://github.com/KSiraswa/krikbuzz-live) · [Judge walkthrough](AI_WALKTHROUGH.md)**

## Portal fields

1. **GitHub repository link** — https://github.com/KSiraswa/krikbuzz-live
2. **Live link to your working solution** — https://krikbuzz-live-production-55d0c841.up.railway.app
3. **What you built, in 3 lines** — 426 characters including two line breaks

```text
Krikbuzz Live turns each scored ball into live scores, commentary and scorecards. Fans can ask questions in English and check answers against the scorecard.
React and Node.js use WebSockets for live updates and Neon PostgreSQL for match history. A local TF-IDF model matches questions to stats calculations.
Next, I would expand the question set with feedback from cricket fans and measure answer accuracy on unseen questions.
```

**Before submitting** — The live link above is the working Railway candidate. Its trial alone falls short of 31 January. Confirm the [hosting decision](DEPLOYMENT.md#availability-through-31-january-2027) first. Render has a prepared Free Blueprint and no verified public deployment. Check the portal declaration personally, including the statements about authorship and understanding every line. Review the [AI usage log](README.md#ai-usage-log) before deciding whether you can attest to it.

**Railway verification on 27 December 2026** — [db41da6](https://github.com/KSiraswa/krikbuzz-live/commit/db41da628b5a3594241954a77dcef205aed76a67) returned 200 for the home page, health and readiness. An isolated Chrome session verified the judge Fan, denied Admin access for that Fan (403), received secure WebSocket frames and saw score changes in the looping replay. Prediction options and the leaderboard loaded. The replay, scorecard, filtered commentary and local AI summary fit 390 × 844 without horizontal overflow. The Fan logged out successfully. This check made no prediction or scoring submissions. For later documentation revisions, compare the live `X-Release` header on [readiness](https://krikbuzz-live-production-55d0c841.up.railway.app/api/ready) with [main](https://github.com/KSiraswa/krikbuzz-live/commits/main/).

## Project summary

A scorer records a cricket delivery once. Fans follow its effects on the live score, commentary, player figures and innings highlights. They can ask a question in English and check the response against the scorecard. When the scorer corrects a mistake, the app retains the event history and publishes a new revision. Fan chat, free predictions and a rules quiz share the match room.

**Try it in a minute.** Create a Fan account, open [Kochi Waves vs Jaipur Suns](https://krikbuzz-live-production-55d0c841.up.railway.app/matches/demo/live) and watch the score change. Choose **Ask AI** and try “How many runs did Ravi make?” Compare with **Scorecard**. Then ask “How many sixes did Sachin hit?” to see how the app handles a player outside the lineup. The looping match replays recorded actions every two seconds. For repeat practice, use the [isolated rehearsal](AI_WALKTHROUGH.md#exact-rehearsal-and-backup).

## Live scoring demonstration

[Open the fixture](https://krikbuzz-live-production-55d0c841.up.railway.app/matches/790c4be3-dca4-4366-b75b-4b429cb92e6e/live) · [Five-minute presenter script and exact questions](AI_WALKTHROUGH.md#five-minutes)

| Item | Verified before presentation |
| --- | --- |
| Administrator | The operator confirmed successful access. Neon independently showed one Admin account. |
| Match | Emerald Strikers (EMR) vs Crimson Royals (CRM), T10, National Cricket Ground, 27 December 2026 at 7:30 pm IST. |
| Lineups | Two active teams, 11 selected players per side, 22 unique players, one fixture and one setup. |
| Toss and first innings | Emerald won and chose to bat. Aarav Sharma faces the first ball with Rohan Kulkarni at the other end. Deepak Hooda opens for Crimson. |
| Starting state | READY, 10 overs per side, setup version 1, score version 0, no score events. The match has not started. |

For the live presentation choose **Admin → Scoring → Start match** on the Emerald fixture. Starting locks the setup. Keep it unstarted until the presentation. Only an Admin can score.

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

The [public Round 2 page](https://acciojob.com/aiopen) describes the project, live link and walkthrough. This matrix uses the seven submission portal checks supplied by the participant. It does not assert an organizer score.

| Portal requirement | Evidence | Status |
| --- | --- | --- |
| Public repository created after 21 December at midnight | [GitHub metadata](https://api.github.com/repos/KSiraswa/krikbuzz-live) shows 26 December 2026 at 10:34:34 IST. | PASS |
| No exposed repository secrets, including history | Redacted all-ref scan and direct secret comparison. See [scan scope](AUDIT_REPORT.md#submission-checks--27-december-2026). | PASS |
| Works from incognito without developer assistance | Public signup, fresh login, live replay, scorecard, Ask AI and logout passed. | PASS |
| Accessible through 31 January 2027 | Trial expiry is expected by 26 January. The Railway Free transition and Render deployment are unverified. See [hosting options](DEPLOYMENT.md#availability-through-31-january-2027). | FAIL on current trial |
| README setup, environment template, test logins, feature status and AI usage | [README](README.md) and [blank environment template](.env.example). The dedicated Fan password is private. Self-service signup is available. | PASS |
| Architecture diagram, data model and trade-offs | [Architecture](ARCHITECTURE.md) sections 1, 3 and 6. | PASS |
| Exact endpoint and tool names | The [implementation inventory](API_DOCUMENTATION.md) needs comparison with the original assigned brief. | UNVERIFIED |

## Limitations and final checklist

The manual match and the looping replay are separate. Local model tests cover examples and cannot establish general accuracy. Gemini, production Redis, real microphone transcription and delivery to a physical push device remain unverified. Chrome installability was checked without installing the app on a user device.

- [x] Build, automated tests, browser checks, migration verification and release review
- [x] Publish the application and verify the hosted commit
- [x] Prepare the isolated T10 rehearsal, screenshots and judge guide
- [x] Confirm production Admin access and verify the database role
- [x] Seed and validate the production T10 without starting play
- [x] Rehearse all five prompts and the scoring correction in isolated Chrome
- [ ] Confirm the hosting allowance and live hostname through 31 January. Follow the [Render checks](DEPLOYMENT.md#render-deployment-and-acceptance) before switching URLs.
- [ ] Compare the original endpoint and tool list with the API inventory when the assigned brief becomes available.
- [ ] Use a private portal field for the reviewer Fan password if requested. Keep live credentials out of the repository, screenshots and ZIP.
- [ ] Sign in privately just before presenting. Verify the Ready row and keep the audit report open.
- [ ] Check the [participant portal](https://indiaaiopen.acciojob.com/) for the assigned brief, remaining time and required fields. Use the repository and live app links above.
- [ ] Present or record the walkthrough as requested by the portal. Attach the requested materials, verify the links and submit personally. Save the confirmation.

## Package locations

| Material | Repository path |
| --- | --- |
| Submission overview and links | [FINAL_SUBMISSION.md](FINAL_SUBMISSION.md) |
| Timed scripts, exact questions, backup and 38 judge answers | [AI_WALKTHROUGH.md](AI_WALKTHROUGH.md) |
| Test evidence and production checks | [AUDIT_REPORT.md](AUDIT_REPORT.md) |
| System diagram, database and API | [ARCHITECTURE.md](ARCHITECTURE.md), [backend/prisma/schema.prisma](backend/prisma/schema.prisma), [API_DOCUMENTATION.md](API_DOCUMENTATION.md) |
| Setup and deployment | [README.md](README.md), [DEPLOYMENT.md](DEPLOYMENT.md) |
| Screenshots | [screenshots/](screenshots/) |
| Isolated scoring backup | [scripts/local-demo.js](scripts/local-demo.js) |
