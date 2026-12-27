const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { once } = require("node:events");
const { setTimeout: delay } = require("node:timers/promises");
const WebSocket = require("ws");
const { startFixture } = require("./fixture");
const { setFirstAdmin } = require("../scripts/first-admin");
const { createDemo, makeActions, compile } = require("../demo");

let app, fan, admin, fixture;
const path = "/api/matches/demo";
async function call(route, token, body, status = 200) {
    const response = await fetch(app.url + route, {
        method: body ? "POST" : "GET",
        headers: { ...(token && { Authorization: "Bearer " + token }), "Content-Type": "application/json" },
        body: body && JSON.stringify(body),
    });
    assert.equal(response.status, status, route + " returned " + response.status);
    return response.json();
}
before(async () => {
    app = await startFixture();
    async function signup(email) {
        const data = await call("/api/auth/signup", null, { email, name: "Test fan", password: randomUUID() }, 201);
        return data.token;
    }
    fan = await signup("fan@example.org");
    admin = await signup("admin@example.org");
    await setFirstAdmin(app.prisma, "admin@example.org");
    const team = code => ({ create: { name: code + " XI", city: code, code } });
    fixture = await app.prisma.match.create({ data: {
        homeTeam: team("ABC"), awayTeam: team("DEF"), venue: "Oval", startsAt: new Date(), format: "ODI",
    } });
});
after(async () => { await app?.close(); });

function subscribe(t, token, since, matchId = "demo") {
    const url = app.url.replace("http:", "ws:") + "/ws?matchId=" + matchId + (since == null ? "" : "&since=" + since);
    const ws = new WebSocket(url, { headers: { Authorization: "Bearer " + token } });
    t.after(() => ws.terminate());
    const messages = [];
    const ready = new Promise((resolve, reject) => {
        ws.on("message", raw => {
            const message = { ...JSON.parse(raw.toString()), received: Date.now() };
            messages.push(message);
            if (message.type === "SUBSCRIBED") resolve(message.seq);
        });
        ws.on("close", () => reject(new Error("Disconnected before subscribing")));
        ws.on("error", reject);
    });
    return { ws, messages, ready };
}

test("authenticated demo contract, stored commentary, questions and admin actions", async () => {
    await call(path + "/balls", null, null, 401);
    await call(path + "/balls?since=-1", fan, null, 400);
    const { matches } = await call("/api/matches", fan);
    assert.ok(matches.some(m => m.id === "demo"));
    assert.equal((await call(path, fan)).match.id, "demo");
    await call(path + "/simulate", fan, {}, 403);
    const { ball } = await call(path + "/simulate", admin, {});
    const { balls } = await call(path + "/balls?since=" + (ball.seq - 1), fan);
    assert.deepEqual(balls[0], ball);
    assert.equal(ball.type, "ball");
    assert.match(ball.commentary, / to /);
    assert.ok(Number.isInteger(ball.seq));
    await call(path + "/ask", null, { question: "Score" }, 401);
    await call(path + "/ask", fan, { question: " " }, 400);
    const answer = await call(path + "/ask", fan, { question: "What is the score?" });
    assert.match(answer.answer, /Kochi Waves [0-9]+\/[0-9]+/);
    assert.match((await call(path + "/ask", fan, { question: "Weather in Spain?" })).answer, /Try a suggestion/);
});

test("recording handles extras, changes innings, loops and reconstructs on a new service", async () => {
    const frames = compile(makeActions());
    const deliveries = frames.map(f => f.report.innings.at(-1).deliveries[0]);
    assert.ok(deliveries.some(d => d.extra === "WIDE"));
    assert.ok(deliveries.some(d => d.extra === "NO_BALL"));
    for (let i = 0; i < frames.length; i++) {
        const d = deliveries[i];
        const row = frames[i].state.innings.at(-1);
        const last = frames[i - 1]?.state.innings.at(-1);
        const previousBalls = row.number === last?.number ? last.balls : 0;
        assert.equal(row.balls, previousBalls + Number(d.legal));
        assert.ok(d.text && !d.text.includes("undefined"));
    }
    assert.equal(frames.at(-1).state.status, "FINISHED");
    const stream = await app.prisma.demoStream.findUniqueOrThrow({ where: { id: "demo" } });
    const time = stream.startedAt.getTime() + 2000 * (frames.length - stream.advances);
    const first = createDemo(app.prisma, () => time);
    const second = createDemo(app.prisma, () => time);
    await first.ready();
    await second.ready();
    assert.equal(first.version(), frames.length + 1);
    assert.equal(first.ball(first.version()).cycle, 2);
    assert.equal(second.ball(second.version()).innings, 1);
    assert.deepEqual(first.ball(1), second.ball(1));
    assert.equal(first.ball(frames.length).status, "FINISHED");
});

test("50 authenticated sockets get ordered, unique low latency deliveries and reconnect", { timeout: 30000 }, async t => {
    const clients = Array.from({ length: 50 }, () => subscribe(t, fan));
    const cursors = await Promise.all(clients.map(client => client.ready));
    const start = Math.max(...cursors);
    const stream = await app.prisma.demoStream.findUniqueOrThrow({ where: { id: "demo" } });
    const due = seq => stream.startedAt.getTime() + 2000 * (seq - 1 - stream.advances);
    await delay(Math.max(0, due(start + 3) + 1000 - Date.now()));
    const latencies = [];
    for (const client of clients) {
        const balls = client.messages.filter(m => m.type === "ball" && m.seq > start);
        assert.deepEqual(balls.map(m => m.seq), [start + 1, start + 2, start + 3]);
        latencies.push(...balls.map(m => m.received - due(m.seq)));
    }
    latencies.sort((a, b) => a - b);
    console.log("Local feed: " + latencies.length + "/150, p95 " + latencies[142] + " ms, max " + latencies.at(-1) + " ms");
    assert.ok(latencies.at(-1) < 1000);
    clients[0].ws.terminate();
    await call(path + "/simulate", admin, {});
    await call(path + "/simulate", admin, {});
    const reconnect = subscribe(t, fan, start + 3);
    const latest = await reconnect.ready;
    assert.ok(latest >= start + 5);
    assert.equal(reconnect.messages.at(-1).type, "SUBSCRIBED");
    await call(path + "/simulate", admin, {});
    await delay(250);
    const sequence = reconnect.messages.filter(m => m.type === "ball").map(m => m.seq);
    assert.ok(sequence.at(-1) > latest);
    assert.deepEqual(sequence, Array.from({ length: sequence.length }, (_, i) => start + 4 + i));
});

test("chat is moderated, scoped, rate limited and persistent", { timeout: 12000 }, async t => {
    const chat = path + "/chat";
    await call(chat, null, { text: "hello" }, 401);
    await call(chat, fan, { text: " " }, 400);
    await call(chat, fan, { text: "you are an idiot" }, 422);
    await call(chat, fan, { text: "nobody likes you" }, 422);
    const listener = subscribe(t, fan);
    await listener.ready;
    const separate = subscribe(t, admin, null, fixture.id);
    await separate.ready;
    const other = subscribe(t, admin, undefined, randomUUID());
    await assert.rejects(other.ready);
    const received = once(listener.ws, "message");
    const { message } = await call(chat, fan, { text: "Great shot!" }, 201);
    await received;
    await delay(50);
    const event = listener.messages.find(m => m.type === "chat");
    assert.deepEqual(event.message, message);
    assert.deepEqual(Object.keys(message.user), ["name"]);
    for (let i = 0; i < 4; i++) await call(chat, fan, { text: "Good game " + i }, 201);
    await call(chat, fan, { text: "One too many" }, 429);
    const history = await call(chat, admin);
    assert.equal(history.messages.length, 5);
    assert.equal(history.messages[0].text, "Great shot!");
    assert.equal(await app.prisma.chatMessage.count(), 5);
    assert.ok(!separate.messages.some(m => m.type === "chat"));
    assert.deepEqual((await call("/api/matches/" + fixture.id + "/chat", fan)).messages, []);
});

test("scoring quiz checks membership, round, one answer and computed leaderboard", async () => {
    const board = "/api/matches/" + fixture.id + "/leaderboard";
    const submit = "/api/matches/" + fixture.id + "/predictions";
    await call(board, null, null, 401);
    const { quiz } = await call(board, fan);
    const body = { round: quiz.round, answer: 3 };
    await call(submit, null, body, 401);
    await call(submit, fan, { ...body, points: 100 }, 400);
    await call(submit, fan, { ...body, round: 10000 }, 409);
    await call(submit, fan, { ...body, answer: -1 }, 400);
    await call(submit, fan, body, 201);
    await call(submit, fan, body, 409);
    const data = await call(board, fan);
    assert.equal(data.quiz.entry.correct, true);
    assert.deepEqual(data.leaderboard, [{ name: "Test fan", points: 1 }]);
});
