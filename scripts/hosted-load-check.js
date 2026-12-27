// Controlled 50-client hosted WebSocket verification script.
// Run ONLY against your own authorized deployment after approval:
//   node scripts/hosted-load-check.js https://krikbuzz-live-production-55d0c841.up.railway.app
const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { once } = require("node:events");
const { setTimeout: delay } = require("node:timers/promises");
const WebSocket = require("../backend/node_modules/ws");

const TARGET_URL = (process.argv[2] || process.env.TARGET_URL || "").replace(/\/+$/, "");
const CLIENT_COUNT = 50;
const WINDOW_TICKS = 10;
let stage = "readiness";
let subscribed = 0;
const closedCodes = {};
const request = (url, options) => fetch(url, { ...options, redirect: "error", signal: AbortSignal.timeout(15000) });

function percentile(sorted, p) {
    if (!sorted.length) return null;
    const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
    return sorted[idx];
}

async function run() {
    if (TARGET_URL !== "https://krikbuzz-live-production-55d0c841.up.railway.app" && !/^http:\/\/127\.0\.0\.1:\d+$/.test(TARGET_URL)) {
        throw new Error("Specify the approved Railway deployment or a loopback test server.");
    }
    const ready = await request(TARGET_URL + "/api/ready");
    assert.equal(ready.status, 200);
    // One account, one session and 50 independent connections. No scoring writes.
    stage = "signup";
    const signup = await request(TARGET_URL + "/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            name: "QA Fan",
            email: "hostload." + randomBytes(10).toString("hex") + "@example.org",
            password: randomBytes(24).toString("hex"),
        }),
    });
    assert.equal(signup.status, 201);
    const { token } = await signup.json();
    assert.ok(token);
    const wsBase = TARGET_URL.replace(/^http/, "ws");
    const headers = { Authorization: "Bearer " + token };
    const sockets = [];
    try {
        stage = "demo metadata";
        const demo = await (await request(TARGET_URL + "/api/matches/demo", { headers })).json();
        const epoch = Date.parse(demo.match.startsAt);
        const alerts = await (await request(TARGET_URL + "/api/matches/demo/alerts", { headers })).json();
        function openSubscriber(since = null) {
            const url = `${wsBase}/ws?matchId=demo${since === null ? "" : `&since=${since}`}`;
            const ws = new WebSocket(url, { handshakeTimeout: 15000 });
            ws.once("open", () => ws.send(JSON.stringify({ token })));
            sockets.push(ws);
            const log = [];
            const readyPromise = new Promise((resolve, reject) => {
                const timer = setTimeout(() => reject(new Error("WebSocket subscribe timeout")), 20000);
                ws.on("error", err => {
                    clearTimeout(timer);
                    reject(err);
                });
                ws.on("close", code => {
                    closedCodes[code] = (closedCodes[code] ?? 0) + 1;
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
                        subscribed++;
                        resolve(event.seq);
                    }
                });
            });
            return { ws, log, ready: readyPromise };
        }

        stage = "subscription";
        const clients = [];
        const subSeqs = [];
        while (clients.length < CLIENT_COUNT) {
            const batch = Array.from({ length: Math.min(5, CLIENT_COUNT - clients.length) }, () => openSubscriber());
            clients.push(...batch);
            subSeqs.push(...await Promise.all(batch.map(c => c.ready)));
        }
        const start = Math.max(...subSeqs);
        assert.equal(clients.filter(c => c.ws.readyState === 1).length, CLIENT_COUNT);

        stage = "delivery window";
        const targetEnd = start + WINDOW_TICKS;
        // A ping/pong measures network round trip separately from the ball arrival spread.
        const pings = await Promise.allSettled(clients.map(async ({ ws }) => {
            const pong = once(ws, "pong", { signal: AbortSignal.timeout(8000) });
            const sent = performance.now();
            ws.ping();
            await pong;
            return Math.round(performance.now() - sent);
        }));
        const roundTrips = pings.filter(p => p.status === "fulfilled").map(p => p.value).sort((a, b) => a - b);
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
        const offsets = [];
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
            for (let i = 1; i < balls.length; i++) interArrivalGaps.push(balls[i].arrived - balls[i - 1].arrived);
            let highest = start;
            const seen = new Set();
            for (const { seq } of balls) {
                if (!seen.has(seq) && seq < highest) outOfOrder++;
                seen.add(seq);
                highest = Math.max(highest, seq);
            }
            for (let i = 0; i < WINDOW_TICKS; i++) {
                const seq = start + 1 + i;
                const matched = balls.filter(b => b.seq === seq);
                if (!matched.length) {
                    missing++;
                    continue;
                }
                duplicates += matched.length - 1;
                const firstSeen = seqFirstArrival.get(seq);
                if (firstSeen !== undefined) spreadMs.push(matched[0].arrived - firstSeen);
                // Cross-machine estimate only. Verify zero manual advances separately.
                offsets.push(matched[0].arrived - (epoch + (seq - 1) * 2000));
            }
        }
        spreadMs.sort((a, b) => a - b);
        offsets.sort((a, b) => a - b);

        stage = "reconnect";
        console.log({ subscribed, missing, duplicates, outOfOrder });
        const firstClient = clients[0];
        const lastSeq = firstClient.log.filter(e => e.type === "ball").at(-1)?.seq ?? start;
        assert.equal(firstClient.ws.readyState, WebSocket.OPEN);
        const closed = once(firstClient.ws, "close", { signal: AbortSignal.timeout(8000) });
        firstClient.ws.close();
        await closed;

        await delay(5000);
        const revived = openSubscriber(lastSeq);
        const revivedSeq = await revived.ready;
        const replayBalls = revived.log.filter(e => e.type === "ball" && e.seq <= revivedSeq)
            .map(({ arrived, ...rest }) => rest);
        const http = await request(TARGET_URL + "/api/matches/demo/balls?since=" + lastSeq, { headers });
        assert.equal(http.status, 200);
        const httpBalls = await http.json();
        const summary = {
            target: TARGET_URL,
            concurrentClients: CLIENT_COUNT,
            accountsUsed: 1,
            pushConfigured: Boolean(alerts.publicKey),
            scheduledOffsetMsAssumingNoAdvances: {
                min: offsets[0], median: percentile(offsets, 50), p95: percentile(offsets, 95), max: offsets.at(-1),
            },
            pingRoundTripMs: {
                samples: roundTrips.length,
                median: percentile(roundTrips, 50), p95: percentile(roundTrips, 95), max: roundTrips.at(-1),
            },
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
                matchesHttpReplay: revivedSeq > lastSeq && replayBalls.length === revivedSeq - lastSeq &&
                    JSON.stringify(httpBalls.balls.slice(0, replayBalls.length)) === JSON.stringify(replayBalls),
            },
        };
        console.log(JSON.stringify(summary, null, 2));
        stage = "result check";
        assert.equal(missing + duplicates + outOfOrder, 0);
        assert.ok(summary.reconnect.matchesHttpReplay);
        stage = "logout";
    } finally {
        for (const ws of sockets) ws.terminate();
        const logout = await request(TARGET_URL + "/api/auth/logout", { method: "POST", headers });
        assert.equal(logout.status, 204);
    }
}

run().catch(err => {
    console.error("Load test failed", {
        stage, subscribed, closedCodes, error: err.name,
        code: /^E[A-Z_]+$/.test(err.code) ? err.code : undefined,
        timeout: /timeout|timed out/i.test(err.message),
        status: Number.isInteger(err.actual) ? err.actual : undefined,
    });
    process.exitCode = 1;
});
