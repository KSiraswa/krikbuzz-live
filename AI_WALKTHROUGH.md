# Krikbuzz Live · Judge walkthrough

[Live site](https://krikbuzz-live-production-55d0c841.up.railway.app) · [Repository](https://github.com/KSiraswa/krikbuzz-live) · [Measured results](AUDIT_REPORT.md) · [Architecture diagram](ARCHITECTURE.md)

**Opening line** — “A scorer enters a delivery once. A fan can watch it arrive, ask what changed and check the answer against the same scorecard. I’ll show what happens when the scorer corrects a mistake.”

The production **Emerald Strikers vs Crimson Royals** T10 is prepared for manual scoring. **Kochi Waves vs Jaipur Suns** is the separate automatic replay. Use the manual match for the five-minute presentation and the local version for practice.

## Five minutes

**Before the clock starts** — Sign in with the existing Admin account at [Log in](https://krikbuzz-live-production-55d0c841.up.railway.app/login). Select **Admin**. The Emerald Strikers vs Crimson Royals row should say **Ready**. Open the [verification report](AUDIT_REPORT.md) in a second tab. Keep sign-in details off screen.

**Save the first start for the presentation.** Starting on Railway locks the setup. Undo corrects a delivery but cannot restore the unstarted fixture. To rehearse, use the [local copy](#exact-rehearsal-and-backup). If the match is already live, check its current score before adding any deliveries.

| Clock | What to click | What to say |
| --- | --- | --- |
| 0:00–0:35 | In **Admin → Match preparation**, find **Emerald Strikers vs Crimson Royals** and click **Scoring**. Check **Ready for the first ball** and **Connected**. [Direct scoring link](https://krikbuzz-live-production-55d0c841.up.railway.app/matches/790c4be3-dca4-4366-b75b-4b429cb92e6e/live) | “A scorer enters each delivery once. Fans can ask what happened and check the answer against the same scorecard. Emerald won the toss and chose to bat.” |
| 0:35–1:15 | Click **Start match**. Under **Record delivery**, click **4**, **6**, then **1**. Wait for 4/0, 10/0 and 11/0 respectively. Click **Undo last action** and confirm **OK**. | “I entered one run by mistake. The correction creates a new revision. The score is now 10/0 after two legal balls.” |
| 1:15–2:30 | Click **Ask AI → Match summary**. Enter questions 2 and 3 below in **Match question**. Press Enter after each. Point to **Local stats**. | “The app recognizes a question type or a player name, then calculates the answer from recorded deliveries. Aarav hit a four and a six.” |
| 2:30–3:20 | Ask question 4 using **Ask by voice** if available, or type it. Type question 5 and show **Unsupported question**. | “Ten runs from two legal balls gives a run rate of thirty. When a player is missing, the assistant says so.” |
| 3:20–4:20 | Scroll to **Innings highlights**, then click the first bar under **Runs by over**. Open **Scorecard**, then **Commentary → Boundaries**. | “The three-neighbour model ranks deliveries. Commentary chooses an example and fills a template. Both boundaries are on the scorecard, and the corrected single is gone.” |
| 4:20–5:00 | Return to **Overview** and show **Connected**. Switch to the results table in the audit report. | “The approved hosted retry delivered all 500 expected updates over 50 concurrent connections. The local assistant works without a Gemini key. The scorecard is the source for every local figure.” |

### Exact questions and expected answers

The following results assume the score is **10/0 after 0.2 overs**. The five prompts and click sequence were checked in Chrome against an isolated copy of the same fixture.

| # | Ask exactly | Check on screen |
| --- | --- | --- |
| 1 | Match summary | Emerald Strikers 10/0, play in progress, run rate 30.00 and Aarav Sharma leading with 10. |
| 2 | Who scored the most runs? | Aarav Sharma with 10. |
| 3 | How many runs did Aarav Sharma make? | 10 from 2 balls, strike rate 500.00, one four and one six, still batting. |
| 4 | What is the run rate? | 30.00 runs per over. |
| 5 | How many sixes did Sachin hit? | No matching player in these teams. |

**Backup** — If the hosted Admin session is unavailable, sign in as a Fan and use the [looping replay](https://krikbuzz-live-production-55d0c841.up.railway.app/matches/demo/live). Ask for a match summary, the top scorer and “How many runs did Ravi make?” Figures change as the recording progresses. Use the local rehearsal for repeatable scoring.

## Ten minutes

1. **0:00–1:00** — Introduce the scorer and fan. Show **Match centre**, **Match history** and the replay link. Point out that history lists results and cancellations and may be empty.
2. **1:00–3:00** — Demonstrate the local toss, XIs, scoring and correction below. Compare both browsers and read the revised total aloud.
3. **3:00–5:00** — On the public replay, try a suggestion, a player question, a missing player and **Match summary**. Check the selected innings. Try the microphone if available.
4. **5:00–6:00** — Compare a ranked highlight with the over chart and commentary. Explain which inputs the two nearest-neighbour algorithms use.
5. **6:00–7:15** — Use the local Fan account to demonstrate chat moderation, a rules quiz, the free prediction panel and the server-computed leaderboard. Avoid posting test messages to a public room.
6. **7:15–8:15** — Reload the scorecard offline, restore connectivity and show the recovery. Explain the difference between a saved view and live replay.
7. **8:15–9:15** — Trace one write through the [architecture diagram](ARCHITECTURE.md), including authorization and the stale-version check.
8. **9:15–10:00** — Describe the Neon timeout, the read-only reproduction and how the revised transaction succeeded. Show actual delivery counts and state the remaining limits.

## Technical presentation · 15–20 minutes

### 0–3 minutes · Frontend and server

Use the opening line and demonstrate a live update. React 19 and Vite serve a single-page app. `AuthApp.jsx` manages sign-in, `Cricket.jsx` selects role-aware screens, and `LiveScore.jsx` connects the scoreboard to reports, controls and the fan room. Node 24, Express 5 and `ws` share a port in production. `backend/production.js` serves fingerprinted assets, applies security headers and probes database readiness. The public deployment terminates HTTPS and WSS at Railway.

### 3–6 minutes · Database and consistency

Show [the Prisma schema](backend/prisma/schema.prisma). Explain the seven migrations in terms of user actions.

| Action | Data and invariant |
| --- | --- |
| Sign in | User has a unique normalized email. AuthSession tracks expiry and revocation. Prisma FAN maps to PostgreSQL USER. |
| Prepare teams | Team and Player identify squads. Match holds participants, format, venue and start time. MatchSetup revisions keep the toss, PlayingMember selections and Innings openers. |
| Score | Each ScoreEvent contains an action and state snapshot with a unique match/version pair. A serializable transaction checks the submitted version. A stale scorer must refresh after a conflict. |
| Correct a mistake | UNDO reads the earlier state identified by undoVersion and appends a new revision. Reports exclude superseded deliveries. Settlement runs after the score commit and can retry on leaderboard reads. |
| Run a replay | DemoStream stores actions, startedAt and manual advances. A fixed sequence is compiled into frames. The clock advances every two seconds and the cursor continues across cycles. |
| Participate | ChatMessage is match-scoped. QuizEntry limits answers per user and round. Prediction enforces a unique match, user and target. The server calculates results and points. |

### 6–9 minutes · Communication and security

Trace a **4** on the manual scoreboard. The server checks a signed, one-hour JWT and the corresponding database session, reads the current role, validates the action and commits the next version. The browser receives a revision notice and refreshes the report. An undo can change the active delivery list, so a client must refresh on corrections.

The [API reference](API_DOCUMENTATION.md) distinguishes `/api/live` revision notifications from `/ws?matchId=demo&since=N` replay. A reconnect receives balls after N in ascending order, then SUBSCRIBED and live events. Demo history comes from the recording. Manual history comes from the report. A heartbeat checks connections. Revocation and expiry close associated sockets. Optional Redis distributes notifications across processes.

Signup grants Fan access. Only the interactive operator can create the first Admin via the setup script. Passwords use bcrypt cost 12. Express applies rate limits, production checks browser origins, chat renders as text and the service worker excludes API calls. Proxy trust must match the network path. The browser and the server both apply role restrictions, with authorization enforced on the server.

### 9–14 minutes · Trace an AI answer

1. **Player resolution** in [matchInsights.js](frontend/src/matchInsights.js) checks explicit player questions against both lineups. Full names and unique first names or surnames work. Absent and ambiguous matches stop here. Player figures refer to the selected innings.
2. **TF-IDF** in [questionModel.js](frontend/src/questionModel.js) normalizes text, folds synonyms, removes stop words and extracts unigrams and adjacent bigrams. Each occurrence contributes `1 + ln((N + 1)/(df + 1))`. The classifier rejects unknown content words.
3. **Cosine similarity** is a dot product after L2 normalization. Each topic keeps its best example. Acceptance requires a score of at least 0.45 and a lead of at least 0.05 over the next topic. These are decision thresholds, not accuracy estimates.
4. **Statistical grounding** maps a topic to calculations over recorded state. Run rate uses runs and legal balls. A recap includes innings totals and available context such as targets and leaders. Joint leaders share credit. The earliest over wins a tie for biggest over. A wrong topic can still give an irrelevant answer.
5. **Commentary** in [language.js](backend/language.js) compares the run total, wicket, extra, over-ending and chase features against 13 labelled examples by squared Euclidean distance. One nearest example selects score, boundary, dismissal, extra, over or chase emphasis. Templates render match figures. A model failure falls back to a plain description.
6. **Highlight ranking** compares each delivery with 11 hand-labelled examples. Squared differences for runs, boundary, wicket and final delivery carry weights 1, 16, 64 and 144. The three nearest examples vote by weighted average with weight `1/(1+distance)`. The three highest-ranked deliveries appear chronologically. This measures editorial importance.
7. **Multinomial Naive Bayes moderation** in [language.js](backend/language.js) combines explicit abuse patterns with two small labelled groups. It normalizes text, filters uninformative words and sums log probabilities with add-one smoothing. The statistical block requires at least two known tokens and an abuse-minus-safe score above 2.4. Patterns can independently block a post. The server returns 422 before storage or 429 on excess posting. Context and multilingual slang remain difficult.
8. **Optional Gemini** receives only unclassified queries after the server repeats the local check. [gemini.js](backend/gemini.js) uses REST, defaults to gemini-2.5-flash and sets a 3.5 second timeout. The question and compact innings data include player names and up to twelve recent deliveries. Avoid private information in questions. Missing configuration produces local unsupported guidance. Provider failures give an unavailable state. Prompts cannot guarantee correct generated claims.
9. **Voice transcription** in [MatchAssistant.jsx](frontend/src/MatchAssistant.jsx) uses SpeechRecognition or webkitSpeechRecognition with en-IN. The browser may send audio to its provider. The transcript enters the typed question path. Denied permission leaves typing available.

### 14–20 minutes · Demonstration and evidence

Run the click sequence below. Finish with the [audit](AUDIT_REPORT.md). The build and 71 tests passed. Both local and hosted runs delivered 500/500 updates. Local scheduled latency was 80 ms median and 118 ms P95. The gradual hosted retry had a 253 ms median and 259 ms P95 ping round trip. The first hosted attempt ended before measurement. Explain why remote inference is outside the scoring transaction, why the first Admin command needed longer to acquire a connection, and which measurements come from a shared hosted session. The tests cover example behavior. There is no held-out accuracy estimate or sustained production capacity claim.

## Exact rehearsal and backup

**Before judging**, install dependencies and build while connected. From the project root on Windows run

```powershell
npm.cmd ci
npm.cmd run setup
npm.cmd run build
node scripts/local-demo.js
```

With dependencies and the build already present, only the last command is needed. It binds a random loopback port, applies migrations to temporary PGlite and seeds the two squads locally. It does not read the Neon credentials. Use the printed URLs. Keep the terminal running. Ctrl+C discards that rehearsal.

1. Open the printed signup URL in a normal browser profile. Create a disposable account. Enter that address at the **local demo** prompt and type **GRANT** if you want to score. Refresh the browser. In a separate profile create a second disposable account and leave it as Fan.
2. In Admin, open **Matches** and find Emerald Strikers vs Crimson Royals. Inspect **Playing XIs** and the toss. Emerald bats first with Aarav Sharma and Rohan Kulkarni against Deepak Hooda. Open the printed manual scoring URL in both profiles. On Admin choose **Start match**. Explain that this locks the match setup.
3. Click **4**, **6**, then **1**, waiting for each save. Expect 11/0 after 0.3 overs. Click **Undo last action** and confirm. Expect 10/0 after 0.2. Compare the Fan scoreboard and **Scorecard**. The production looping demo cannot be manually scored.
4. In the local Fan profile open the printed looping demo. In **Fan chat**, send “What a great start!” and then “You are an idiot” to show the explicit moderation rule. Answer **Scoring quiz**. In the free predictions panel enter an open over choice if available. Watch for the target over to finish, then inspect the leaderboard. A partial over can be void. If no target is open, wait for the next cycle.
5. On Railway sign in and open **Watch the T10 demo** or use [the direct link](https://krikbuzz-live-production-55d0c841.up.railway.app/matches/demo/live). Check **Connected** and watch two updates. If connectivity fails, use the local replay instead.
6. Select **Scorecard**, **Commentary** and **Ask AI**. Ask “Who scored the most runs?”, “How many runs did Ravi make?”, “How many sixes did Sachin hit?” and “Match summary”. Compare the selected innings. Ravi Dev may have no figures yet. Try “Weather in Spain?” to show the unsupported path. Use **Ask by voice** if available and ask “What is the run rate?” Type it if the microphone is unavailable.
7. Compare **Innings highlights** to **Commentary** and select a **Runs by over** bar. Open **Scorecard**, wait for the service worker, set DevTools Network to Offline and reload the same tab. Show **Offline scorecard**. Restore the network and choose **Retry connection**. A saved scorecard needs an unexpired local session. On a supported browser use the install option in the browser menu. Wicket alerts require server VAPID keys and user permission.
8. If all live screens fail, use the [screenshot index](FINAL_SUBMISSION.md). Identify each capture as hosted or local.

## 38 questions judges may ask

1. **What problem does the product solve?**
   Scorers record deliveries once. Fans can follow, question and verify the same match without waiting for a separate report.

2. **What is live in the public demo?**
   The stream updates in real time from a recorded T10 script. A manually scored match instead changes when an authorized scorer submits an event.

3. **Where did you use AI during development?**
   Codex and Antigravity assisted with implementation, debugging, test coverage and documentation. Explain one specific change you reviewed, such as the transaction timeout, and show its test.

4. **Which parts of the product use machine learning?**
   Question matching, commentary selection, highlight ranking and chat moderation use small example-based models. An optional provider handles some unmatched questions.

5. **Why use a local classifier?**
   The intent list is small, answers can be checked against the scorecard and common questions need no external inference request.

6. **How does TF-IDF help?**
   A term that appears in many example questions contributes less than one that distinguishes a topic. Word pairs preserve some context.

7. **What does cosine similarity compare?**
   It compares the direction of the normalized question vector with each labelled example. The highest example score for each topic enters the final decision.

8. **Why have two thresholds?**
   A minimum score rejects weak matches. A minimum lead rejects close calls between two topics.

9. **How accurate is the model?**
   The tests check selected phrases and edge cases. A defensible accuracy estimate would require an independent labelled evaluation set.

10. **How do you handle “Ravi”?**
   A unique roster token resolves to Ravi Dev. If several players match, the answer asks for a full name.

11. **Why try an absent player?**
   It demonstrates how the system declines an unknown name instead of presenting a team figure as a personal statistic.

12. **What grounds a summary?**
   The code reads innings totals, match status and available rate, target and leader figures from the report.

13. **How are ties treated?**
   Batting and bowling leaders can share first place. For equal over totals, the earliest over wins.

14. **How does commentary choose a sentence?**
   One nearest numeric example selects the emphasis and a deterministic template supplies the wording. The delivery record provides the figures.

15. **What if commentary fails?**
   Report building can use a plain delivery description. Score writes do not call an external text model.

16. **How are highlights chosen?**
   Each ball gets an importance estimate from three nearby examples. The three top balls are then displayed in match order.

17. **Who decided what is important?**
   The developers labelled examples and weighted features. The ranking reflects that editorial choice and can miss a meaningful moment.

18. **How does chat moderation work?**
   It checks normalized patterns and compares smoothed word likelihoods from safe and abusive examples. The server blocks flagged posts before storage.

19. **Can moderation make mistakes?**
   Yes. Small training sets miss slang and context. Evaluate false positives and negatives with more diverse reviewed messages.

20. **What goes to Gemini?**
   When enabled, an unmatched question and compact innings context including player names go to the server-side provider. The app excludes account credentials and chat from that context.

21. **Can Gemini invent numbers?**
   Yes. The prompt constrains the response, but there is no complete fact checker. Verify generated figures against the scorecard.

22. **What happens without a provider key?**
   The local models still work. Unmatched questions receive unsupported guidance and the server skips remote inference.

23. **Does the project train a speech model?**
   The browser supplies transcription. The app passes text to the normal question handler. Users can always type.

24. **How do you stop two scorers recording the same version?**
   The server checks the current version inside a serializable transaction. A unique match and version pair protects the log.

25. **Does undo remove evidence?**
   It appends a new event containing a previous state. The original delivery remains in the audit history.

26. **Why do some manual sequence numbers skip?**
   Selections, starts and corrections also consume versions. The ball feed lists active deliveries. A revision notice prompts a report refresh.

27. **How does reconnect work?**
   A client provides its last sequence. The server drains newer deliveries before the subscription acknowledgement and continues with live events.

28. **How does the demo survive a restart?**
   A persisted start time, action list and manual advance count determine the current frame. The server reconstructs it when needed.

29. **How do you manage repeated report requests?**
   Overlapping reads for the same manual match share one promise. It is cleared on completion or a new score.

30. **Can a Fan assign Admin privileges?**
   Signup always creates a Fan. The first-Admin command needs trusted database access, an existing account, zero Admins and an exact confirmation.

31. **Why did a database check work while setup failed?**
   The simple query succeeded, but Prisma could time out acquiring a transaction at two seconds. A read-only reproduction verified the longer wait.

32. **What happens on logout?**
   The current session is revoked. Related sockets close and its push registration is removed. Separate login sessions remain independent.

33. **How are free prediction points protected?**
   The server checks the open target and Fan role, enforces uniqueness and computes the result. Unfinished overs can be void and corrections can reopen entries.

34. **What is stored offline?**
   The tab saves scorecard projections including player names. It omits chat and the delivery log. The service worker caches public assets. Logout clears the snapshot.

35. **What did Chrome verify?**
   It found no installability errors and the local test recovered an offline scorecard. Actual installation and microphone behavior still depend on the device.

36. **What does the load test establish?**
   It measures a short ten-ball window, delivery ordering and one reconnect. It cannot establish a capacity ceiling or long-term reliability.

37. **How would you scale the service?**
   Measure database and event-loop load, test the Redis relay across replicas and validate session revocation and reconnect behavior under failures.

38. **What would you improve next?**
   Collect independent examples for intent and moderation evaluation, measure longer sessions and validate microphone, push and optional provider behavior on real devices.
