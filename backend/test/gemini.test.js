const { test } = require("node:test");
const assert = require("node:assert/strict");
const { askWithFallback, resolveWithFallback, compactReport } = require("../gemini");

const state = {
    format: "T20",
    status: "LIVE",
    result: null,
    teams: [
        { id: "a", name: "Kites", players: [{ id: "p1", name: "Dev Roy" }, { id: "p2", name: "Amir Singh" }] },
        { id: "b", name: "Rovers", players: [{ id: "p3", name: "Jo Ray" }] },
    ],
    innings: [],
};
const row = {
    number: 1,
    battingTeamId: "a",
    bowlingTeamId: "b",
    runs: 18,
    wickets: 1,
    balls: 6,
    target: null,
    strikerId: "p2",
    nonStrikerId: null,
    bowlerId: "p3",
    extras: { wides: 1, noBalls: 0, byes: 0, legByes: 0 },
    batters: {
        p1: { runs: 10, balls: 4, fours: 1, sixes: 1, dismissal: "bowled b Jo Ray" },
        p2: { runs: 7, balls: 2, fours: 1, sixes: 0, dismissal: null },
    },
    bowlers: { p3: { balls: 6, runs: 18, wickets: 1, maidens: 0, wides: 1, noBalls: 0 } },
    deliveries: [{ over: 1, label: "0.6", total: 4, text: "Jo Ray to Amir Singh, FOUR." }],
};
const fallbackText = "I couldn’t match that question. Try a suggestion or enter a player’s full name.";

test("returns local answer directly without calling Gemini when matched", async () => {
    let called = 0;
    const answer = await askWithFallback(
        { apiKey: "test-key", fetchImpl: async () => { called++; throw new Error("should not call"); } },
        { question: "What is the score?", state, row, localAnswer: "Kites 18/1 after 1.0 overs.", fallbackText }
    );
    assert.equal(called, 0);
    assert.equal(answer, "Kites 18/1 after 1.0 overs.");
});

test("uses Gemini for unclassified match questions when configured and passes grounded report", async () => {
    let captured;
    const answer = await askWithFallback(
        {
            apiKey: "secret-key-not-leaked",
            model: "gemini-2.5-flash",
            fetchImpl: async (url, init) => {
                captured = { url, init };
                return {
                    ok: true,
                    json: async () => ({ candidates: [{ content: { parts: [{ text: "Dev Roy scored 10 off 4 balls while Amir Singh is on 7 off 2." }] } }] }),
                };
            },
        },
        { question: "Compare both openers", state, row, localAnswer: fallbackText, fallbackText }
    );
    assert.match(answer, /Dev Roy scored 10/);
    assert.ok(!captured.url.includes("secret-key-not-leaked"));
    assert.equal(captured.init.headers["x-goog-api-key"], "secret-key-not-leaked");
    const body = JSON.parse(captured.init.body);
    assert.match(body.contents[0].parts[0].text, /"runs":18/);
});

test("falls back cleanly on absent key, HTTP errors, timeouts, and UNSUPPORTED", async () => {
    assert.equal(compactReport(state, row).batters.length, 2);
    assert.equal(await askWithFallback({}, { question: "Compare", state, row, localAnswer: fallbackText, fallbackText }), fallbackText);
    for (const fetchImpl of [
        async () => ({ ok: false, status: 500 }),
        async () => { throw new Error("TimeoutError"); },
        async () => ({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: "UNSUPPORTED" }] } }] }) }),
        async () => ({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: "undefined runs" }] } }] }) }),
    ]) {
        const result = await askWithFallback({ apiKey: "k", fetchImpl }, { question: "Q", state, row, localAnswer: fallbackText, fallbackText });
        assert.equal(result, fallbackText);
    }
});

test("resolveWithFallback distinguishes answered, unsupported and unavailable outcomes", async () => {
    const localMatched = await resolveWithFallback(
        { apiKey: "k" },
        { question: "Score", state, row, localAnswer: "Kites 18/1", localKind: "matched", fallbackText }
    );
    assert.deepEqual(localMatched, { answer: "Kites 18/1", status: "answered", source: "local" });

    const absentPlayer = await resolveWithFallback(
        { apiKey: "k", fetchImpl: async () => { throw new Error("must not call"); } },
        { question: "Sachin", state, row, localAnswer: "No matching player in these teams.", localKind: "absent_player", fallbackText }
    );
    assert.deepEqual(absentPlayer, { answer: "No matching player in these teams.", status: "unsupported", source: "local" });

    const noKey = await resolveWithFallback(
        {},
        { question: "Compare", state, row, localAnswer: fallbackText, localKind: "unclassified", fallbackText }
    );
    assert.deepEqual(noKey, { answer: fallbackText, status: "unsupported", source: "local" });

    const geminiOut = await resolveWithFallback(
        {
            apiKey: "k",
            fetchImpl: async () => ({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: "UNSUPPORTED" }] } }] }) }),
        },
        { question: "Weather?", state, row, localAnswer: fallbackText, localKind: "unclassified", fallbackText }
    );
    assert.deepEqual(geminiOut, { answer: fallbackText, status: "unsupported", source: "gemini" });

    const geminiDown = await resolveWithFallback(
        { apiKey: "k", fetchImpl: async () => ({ ok: false, status: 503 }) },
        { question: "Compare openers", state, row, localAnswer: fallbackText, localKind: "unclassified", fallbackText }
    );
    assert.equal(geminiDown.status, "unavailable");
    assert.equal(geminiDown.source, "gemini");
    assert.match(geminiDown.answer, /temporarily unavailable/);
});
