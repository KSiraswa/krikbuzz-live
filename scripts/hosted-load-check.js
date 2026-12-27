// Controlled 50-client hosted WebSocket verification script.
// Run ONLY against your own authorized deployment after approval:
//   node scripts/hosted-load-check.js https://krikbuzz-live-production-55d0c841.up.railway.app
const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { once } = require("node:events");
const { setTimeout: delay } = require("node:timers/promises");
const WebSocket = require("../backend/node_modules/ws");

const TARGET_URL = (process.argv[2] || process.env.TARGET_URL || "").replace(/\/+$/, "");
const CLIENT_COUNT = Number(process.env.LOAD_CLIENTS || 50);
const ACCOUNT_COUNT = Math.min(CLIENT_COUNT, Number(process.env.LOAD_ACCOUNTS || 10));
const WINDOW_TICKS = Number(process.env.LOAD_TICKS || 10);

function connectWs(url, token) {
    return new WebSocket(url, { headers: { Authorization: `Bearer ${token}` } });
}

async function postJson(url, body, token) {
    const headers = { "Content-Type": "application/json" };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(url, { method: "POST", headers, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
}

function percentile(sorted, p) {
    if (!sorted.length) return null;
    const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
    return sorted[idx];
}

async function run() {
    if (!TARGET_URL || !/^https?:\/\//.test(TARGET_URL)) {
        throw new Error("Pass target URL as argument: node scripts/hosted-load-check.js https://...");
    }

    const ready = await fetch(`${TARGET_URL}/api/ready`);
    assert.equal(ready.status, 200, `Expected /api/ready 200, got ${ready.status}`);

    const batchTag = `${Date.now()}-${randomBytes(3).toString("hex")}`;
    const password = randomBytes(18).toString("hex") + "Aa1!";
    const accounts = Array.from({ length: ACCOUNT_COUNT }, (_, i) => ({
        name: `Host Load ${i}`,
        email: `hostload.${batchTag}.${i}@example.com`,
        password,
    }));

    // Keep signups <= 15 per batch so IP signup rate-limit (20 / 15m) is respected cleanly,
    // then open CLIENT_COUNT independent authenticated AuthSession tokens via /login.
    for (const acc of accounts) {
        const res = await postJson(`${TARGET_URL}/api/auth/signup`, acc);
        assert.equal(res.status, 201, `Signup failed (${res.status}): ${res.data?.error || "unknown"}`);
    }

    const tokens = [];
    for (let i = 0; i < CLIENT_COUNT; i++) {
        const acc = accounts[i % accounts.length];
        const res = await postJson(`${TARGET_URL}/api/auth/login`, {
            email: acc.email,
            password: acc.password,
        });
        assert.equal(res.status, 200, `Login failed (${res.status}): ${res.data?.error || "unknown"}`);
        tokens.push(res.data.token);
    }
    assert.equal(new Set(tokens).size, CLIENT_COUNT);

    const wsBase = TARGET_URL.replace(/^http:/, "ws:").replace(/^https:/, "wss:");
    const sockets = [];
    try {
        function openSubscriber(token, since = null) {
            const url = `${wsBase}/ws?matchId=demo${since === null ? "" : `&since=${since}`}`;
            const ws = connectWs(url, token);
            sockets.push(ws);
            const log = [];
            const readyPromise = new Promise((resolve, reject) => {
                const timer = setTimeout(() => reject(new Error("WebSocket subscribe timeout")), 20000);
                ws.on("error", err => {
                    clearTimeout(timer);
                    reject(err);
                });
                ws.on("close", code => {
                    if (!log.some(e => e.type === "SUBSCRIBED")) {
                        clearTimeout(timer);
                        reject(new Error(`Closed before SUBSCRIBED (${code})`));
                    }
                });
                ws.on("message", raw => {
                    const arrived = Date.now();
                    const event = JSON.parse(String(raw));
                    log.push({ ...event, arrived });
                    if (event.type === "SUBSCRIBED") {
                        clearTimeout(timer);
                        resolve(event.seq);
                    }
                });
            });
            return { ws, log, ready: readyPromise };
        }

        const clients = tokens.map(t => openSubscriber(t));
        const subSeqs = await Promise.all(clients.map(c => c.ready));
        const start = Math.max(...subSeqs);
        assert.equal(clients.filter(c => c.ws.readyState === 1).length, CLIENT_COUNT);

        const targetEnd = start + WINDOW_TICKS;
        const deadline = Date.now() + (WINDOW_TICKS * 2500) + 8000;
        while (Date.now() < deadline) {
            const allDone = clients.every(c => c.log.some(e => e.type === "ball" && e.seq >= targetEnd));
            if (allDone) break;
            await delay(250);
        }

        let missing = 0;
        let duplicates = 0;
        let outOfOrder = 0;
        const spreadMs = [];
        const interArrivalGaps = [];

        const seqFirstArrival = new Map();
        for (let seq = start + 1; seq <= targetEnd; seq++) {
            const arrivals = clients
                .map(c => c.log.find(e => e.type === "ball" && e.seq === seq)?.arrived)
                .filter(Boolean);
            if (arrivals.length) seqFirstArrival.set(seq, Math.min(...arrivals));
        }

        for (const c of clients) {
            const balls = c.log.filter(e => e.type === "ball" && e.seq > start && e.seq <= targetEnd);
            for (let i = 0; i < WINDOW_TICKS; i++) {
                const seq = start + 1 + i;
                const matched = balls.filter(b => b.seq === seq);
                if (!matched.length) {
                    missing++;
                    continue;
                }
                duplicates += matched.length - 1;
                if (balls[i]?.seq !== seq) outOfOrder++;
                const firstSeen = seqFirstArrival.get(seq);
                if (firstSeen !== undefined) spreadMs.push(matched[0].arrived - firstSeen);
                if (i > 0 && balls[i - 1]) interArrivalGaps.push(matched[0].arrived - balls[i - 1].arrived);
            }
        }
        spreadMs.sort((a, b) => a - b);

        const firstClient = clients[0];
        const lastSeq = firstClient.log.filter(e => e.type === "ball").at(-1)?.seq ?? start;
        firstClient.ws.close();
        await once(firstClient.ws, "close");

        await delay(5000);
        const revived = openSubscriber(tokens[0], lastSeq);
        const revivedSeq = await revived.ready;
        await delay(2800);
        const replayBalls = revived.log.filter(e => e.type === "ball").map(({ arrived, ...rest }) => rest);
        const httpBallsRes = await fetch(`${TARGET_URL}/api/matches/demo/balls?since=${lastSeq}`, {
            headers: { Authorization: `Bearer ${tokens[0]}` },
        });
        const httpBalls = await httpBallsRes.json();

        const summary = {
            target: TARGET_URL,
            concurrentClients: CLIENT_COUNT,
            accountsUsed: ACCOUNT_COUNT,
            windowStartSeq: start + 1,
            windowEndSeq: targetEnd,
            expectedEvents: CLIENT_COUNT * WINDOW_TICKS,
            receivedEvents: CLIENT_COUNT * WINDOW_TICKS - missing,
            missingEvents: missing,
            duplicateEvents: duplicates,
            outOfOrderEvents: outOfOrder,
            fanoutSpreadMs: {
                min: spreadMs[0] ?? null,
                median: percentile(spreadMs, 50),
                p95: percentile(spreadMs, 95),
                max: spreadMs.at(-1) ?? null,
            },
            maxInterArrivalGapMs: interArrivalGaps.length ? Math.max(...interArrivalGaps) : null,
            reconnect: {
                sinceSeq: lastSeq,
                resumedAtSeq: revivedSeq,
                replayedEvents: revived.log.map(e => `${e.type}-${e.seq}`),
                matchesHttpReplay: JSON.stringify(httpBalls.balls.slice(0, replayBalls.length)) === JSON.stringify(replayBalls),
            },
        };
        console.log(JSON.stringify(summary, null, 2));
    } finally {
        for (const ws of sockets) ws.terminate();
        await Promise.allSettled(
            tokens.map(token => fetch(`${TARGET_URL}/api/auth/logout`, {
                method: "POST",
                headers: { Authorization: `Bearer ${token}` },
            }))
        );
    }
}

run().catch(err => {
    console.error("Hosted load test failed:", err.message);
    process.exitCode = 1;
});
