const DEFAULT_MODEL = "gemini-2.5-flash";
const TIMEOUT_MS = 3500;

function compactReport(state, row) {
    const team = id => state.teams.find(t => t.id === id);
    const names = new Map(state.teams.flatMap(t => t.players.map(p => [p.id, p.name])));
    const batters = Object.entries(row.batters || {}).map(([id, b]) => ({
        name: names.get(id), runs: b.runs, balls: b.balls, fours: b.fours, sixes: b.sixes,
        status: b.dismissal || "not out",
    }));
    const bowlers = Object.entries(row.bowlers || {}).map(([id, b]) => ({
        name: names.get(id), balls: b.balls, runs: b.runs, wickets: b.wickets,
        maidens: b.maidens ?? 0, wides: b.wides ?? 0, noBalls: b.noBalls ?? 0,
    }));
    return {
        format: state.format,
        status: state.status,
        result: state.result,
        inningsNumber: row.number,
        battingTeam: team(row.battingTeamId)?.name,
        bowlingTeam: team(row.bowlingTeamId)?.name,
        runs: row.runs,
        wickets: row.wickets,
        legalBalls: row.balls,
        target: row.target,
        extras: row.extras,
        striker: names.get(row.strikerId) || null,
        nonStriker: names.get(row.nonStrikerId) || null,
        bowler: names.get(row.bowlerId) || null,
        batters,
        bowlers,
        recentDeliveries: (row.deliveries || []).slice(0, 12).map(d => ({
            over: d.over, label: d.label, total: d.total, text: d.text,
        })),
    };
}

async function askGemini({ apiKey, model = DEFAULT_MODEL, fetchImpl = fetch }, { question, state, row }) {
    if (!apiKey || typeof apiKey !== "string" || !apiKey.trim()) return null;
    const context = JSON.stringify(compactReport(state, row));
    const prompt = [
        "You are a factual cricket match assistant for Krikbuzz Live.",
        "Answer the user question using ONLY the JSON match data below.",
        "Keep your answer concise (1-3 sentences). Never invent players, figures, future outcomes, or external facts.",
        "If the question cannot be answered strictly from the JSON match data (including missing players, weather, external matches, or predictions), reply EXACTLY with: UNSUPPORTED",
        "",
        "Match JSON:",
        context,
        "",
        "Question: " + question,
    ].join("\n");
    const endpoint = "https://generativelanguage.googleapis.com/v1beta/models/" +
        encodeURIComponent(model) + ":generateContent";
    const response = await fetchImpl(endpoint, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": apiKey.trim(),
        },
        body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0.1, maxOutputTokens: 160 },
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) return null;
    const payload = await response.json().catch(() => null);
    const text = payload?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    if (!text || text === "UNSUPPORTED" || /\b(undefined|NaN|null)\b/.test(text)) return null;
    return text;
}

async function askWithFallback(config, { question, state, row, localAnswer, fallbackText }) {
    if (localAnswer && localAnswer !== fallbackText) return localAnswer;
    try {
        const external = await askGemini(config || {}, { question, state, row });
        if (external) return external;
    } catch {
        // Automatic fallback to local answer on timeout or provider failure.
    }
    return localAnswer || fallbackText;
}

module.exports = { askWithFallback, compactReport };
