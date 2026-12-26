# krikbuzz-live
AI-powered real-time cricket match centre

## Ask Krikbuzz

Sign in and open **Ask AI** on a live or finished fixture. Pick an innings
to see a recap and a chart of its latest ten overs. Select a bar to review
the deliveries, including wides and no-balls. Try these questions or type
a player's full name as recorded in the playing XI.

- Who scored the most runs?
- Who took the last wicket?
- How many runs do they need?
- What's the current partnership?
- Which over had the most runs?

Answers follow the selected innings. **Match summary** and **Who won?**
cover the whole match. Live revisions, including scoring corrections,
refresh the answer. Switching innings clears the question.

The assistant runs in the browser. A nearest-neighbour classifier uses
TF-IDF weights for words and word pairs to match English questions against
labelled examples in `frontend/src/questionModel.js`. The topic selects
a calculation in `frontend/src/matchInsights.js`. The app reads the same
authenticated report as the scorecard. It keeps questions in page memory
and requires no external AI service, API key or additional database tables.

The classifier covers a limited set of cricket topics. It can misinterpret
unusual wording, and weak or ambiguous matches prompt a retry. Check the
scorecard or commentary for the underlying figures. The top bowler is
ranked by wickets credited, excluding run outs. Tied players share the
lead. The biggest over includes extras and selects the earliest tie.

## Development

See the [backend setup and API guide](backend/README.md) for Node.js,
Neon and authentication setup. Run `npm start` in `backend` and
`npm run dev` in `frontend`. Restart Express after updating the report
API so deliveries include the one-based `over` and the `legal` flag.

Run `npm test` in each directory. The frontend also provides
`npm run lint` and `npm run build`. Backend integration tests use a
temporary in-memory database.
