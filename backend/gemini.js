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
    if (!apiKey || typeof apiKey !== "string" || !apiKey.trim()) return { ok: false, reason: "unconfigured" };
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
    if (!response.ok) return { ok: false, reason: "unavailable" };
    const payload = await response.json().catch(() => null);
    const text = payload?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    if (!text) return { ok: false, reason: "unavailable" };
    if (text === "UNSUPPORTED") return { ok: false, reason: "unsupported" };
    if (/\b(undefined|NaN|null)\b/.test(text)) return { ok: false, reason: "unavailable" };
    return { ok: true, text };
}

const UNAVAILABLE_TEXT = "The optional AI service is temporarily unavailable. Try a suggested cricket question or a player’s full name.";

async function resolveWithFallback(config, { question, state, row, localAnswer, localKind, fallbackText }) {
    const matched = localKind ? localKind === "matched" : Boolean(localAnswer && localAnswer !== fallbackText);
    if (matched) return { answer: localAnswer, status: "answered", source: "local" };
    if (localKind && localKind !== "unclassified") {
        return { answer: localAnswer, status: "unsupported", source: "local" };
    }
    if (!config?.apiKey || typeof config.apiKey !== "string" || !config.apiKey.trim()) {
        return { answer: localAnswer || fallbackText, status: "unsupported", source: "local" };
    }
    try {
        const external = await askGemini(config, { question, state, row });
        if (external.ok) return { answer: external.text, status: "answered", source: "gemini" };
        if (external.reason === "unsupported") {
            return { answer: fallbackText, status: "unsupported", source: "gemini" };
        }
        return { answer: UNAVAILABLE_TEXT, status: "unavailable", source: "gemini" };
    } catch {
        return { answer: UNAVAILABLE_TEXT, status: "unavailable", source: "gemini" };
    }
}

async function askWithFallback(config, options) {
    const result = await resolveWithFallback(config, options);
    return result.status === "unavailable" ? (options.localAnswer || options.fallbackText) : result.answer;
}

module.exports = { askWithFallback, resolveWithFallback, compactReport };
