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
    assert.equal(answer.status, "answered");
    assert.equal(answer.source, "local");
    assert.match((await call(path + "/ask", fan, { question: "How many runs did Arun make?" })).answer, /Arun Nair/);
    const patel = await call(path + "/ask", fan, { question: "How many runs did Patel make?" });
    assert.match(patel.answer, /More than one player.*Amar Patel and Ben Patel/);
    assert.equal(patel.status, "unsupported");
    const weather = await call(path + "/ask", fan, { question: "Weather in Spain?" });
    assert.match(weather.answer, /Try a suggestion/);
    assert.equal(weather.status, "unsupported");
    const sachin = await call(path + "/ask", fan, { question: "How many sixes did Sachin hit?" });
    assert.match(sachin.answer, /No matching player.*Try a suggestion/);
    assert.equal(sachin.status, "unsupported");
});

test("a failing commentary model cannot break cold score reads or delivery history", async t => {
    const language = require("../language");
    const model = t.mock.method(language, "commentary", () => { throw new Error("offline"); });
    const demo = createDemo(app.prisma);
    await demo.ready();
    await demo.match();
    await demo.score();
    assert.equal(model.mock.callCount(), 0);
    assert.match(demo.ball(1).commentary, / to .*1 run\./);
    assert.ok(model.mock.callCount() > 0);
    assert.ok((await demo.score(true)).state.innings.at(-1).deliveries.length);
});

test("positive second-person chat is allowed and directed abuse is rejected", () => {
    const { abusive } = require("../language");
    for (const text of ["You are a wonderful player", "I love you team", "You are a fantastic batter",
        "You are a legend", "You are amazing", "You are the best", "Well bowled!"]) assert.equal(abusive(text), false, text);
    for (const text of ["You are an idiot", "Nobody likes you", "You are a disgrace",
        "You are a terrible person", "kill yourself", "You are useless", "You're trash", "b!tch"]) assert.equal(abusive(text), true, text);
});

test("demo fixture keeps LIVE status on match feeds across cycle boundaries", async () => {
    const frames = compile(makeActions());
    const stream = await app.prisma.demoStream.findUniqueOrThrow({ where: { id: "demo" } });
    const endTime = stream.startedAt.getTime() + 2000 * (frames.length - 1 - stream.advances);
    const demo = createDemo(app.prisma, () => endTime);
    await demo.ready();
    assert.equal((await demo.score()).state.status, "FINISHED");
    assert.equal((await demo.match()).score.status, "LIVE");
    assert.equal((await demo.match()).setup.stage, "LIVE");
    assert.equal((await demo.card()).status, "LIVE");
    assert.match((await demo.card()).result, /Jaipur Suns won/);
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
    await call(submit, admin, body, 403);
    assert.equal((await call(board, admin)).quiz.canEnter, false);
    await call(submit, fan, { ...body, points: 100 }, 400);
    await call(submit, fan, { ...body, round: 10000 }, 409);
    await call(submit, fan, { ...body, answer: -1 }, 400);
    await call(submit, fan, body, 201);
    await call(submit, fan, body, 409);
    const data = await call(board, fan);
    assert.equal(data.quiz.entry.correct, true);
    assert.deepEqual(data.leaderboard, [{ name: "Test fan", points: 1 }]);
});

test("live fan predictions lock before outcome, auto-settle on match events, and update leaderboard", async () => {
    const squad = async (code, city) => app.prisma.team.create({
        data: {
            city, name: city + " XI", code,
            players: { create: Array.from({ length: 11 }, (_, i) => ({
                name: code + " P" + (i + 1), jerseyNumber: i + 1, role: "BATTER",
            })) },
        },
        include: { players: { orderBy: { jerseyNumber: "asc" } } },
    });
    const home = await squad("H1", "Home");
    const away = await squad("A1", "Away");
    const match = await app.prisma.match.create({
        data: { homeTeamId: home.id, awayTeamId: away.id, venue: "Park", startsAt: new Date("2099-09-01T12:00:00Z"), format: "T20" },
    });
    const base = "/api/matches/" + match.id;
    await app.prisma.matchSetup.create({
        data: {
            matchId: match.id, version: 1, tossWinnerId: home.id, decision: "BAT",
            members: { createMany: { data: [
                ...home.players.map(p => ({ playerId: p.id, teamId: home.id })),
                ...away.players.map(p => ({ playerId: p.id, teamId: away.id })),
            ] } },
            innings: { create: {
                number: 1, battingTeamId: home.id, bowlingTeamId: away.id, overLimit: 20,
                strikerId: home.players[0].id, nonStrikerId: home.players[1].id, bowlerId: away.players[0].id,
            } },
        },
    });

    const board0 = await call(base + "/leaderboard", fan);
    assert.deepEqual(board0.challenge.open.map(o => o.target), ["MATCH_WINNER", "OVER:1:1"]);
    await call(base + "/predictions", admin, { target: "OVER:1:1", pick: "6-10" }, 403);
    await call(base + "/predictions", fan, { target: "OVER:1:1", pick: "6-10", points: 99 }, 400);
    await call(base + "/predictions", fan, { target: "OVER:1:1", pick: "INVALID" }, 400);
    await call(base + "/predictions", fan, { target: "OVER:1:1", pick: "6-10" }, 201);
    await call(base + "/predictions", fan, { target: "OVER:1:1", pick: "0-5" }, 409);
    await call(base + "/predictions", fan, { target: "MATCH_WINNER", pick: "AWAY" }, 201);

    let score = await call(base + "/score", admin, { version: 0, type: "START", setupVersion: 1 }, 201);
    score = await call(base + "/score", admin, { version: score.version, type: "BALL", runs: 4 }, 201);
    // Over 1 has started, so OVER:1:1 must now be locked and OVER:1:2 open.
    const boardMid = await call(base + "/leaderboard", fan);
    assert.deepEqual(boardMid.challenge.open.map(o => o.target), ["MATCH_WINNER", "OVER:1:2"]);
    await call(base + "/predictions", fan, { target: "OVER:1:1", pick: "0-5" }, 409);

    for (let i = 0; i < 4; i++) score = await call(base + "/score", admin, { version: score.version, type: "BALL", runs: 1 }, 201);
    score = await call(base + "/score", admin, { version: score.version, type: "BALL", runs: 0 }, 201); // Total over 1 = 8 (6-10)
    const boardOver = await call(base + "/leaderboard", fan);
    assert.equal(boardOver.challenge.entries.find(e => e.target === "OVER:1:1").correct, true);
    assert.deepEqual(boardOver.leaderboard, [{ name: "Test fan", points: 1 }]);

    // Undo reverts ball 6, so OVER:1:1 returns to pending until over completes again.
    score = await call(base + "/score", admin, { version: score.version, type: "UNDO" }, 201);
    assert.equal((await call(base + "/leaderboard", fan)).challenge.entries.find(e => e.target === "OVER:1:1").settledAt, null);
    score = await call(base + "/score", admin, { version: score.version, type: "BALL", runs: 0 }, 201);

    // Finish innings 1 all out and chase in 2nd innings -> settles MATCH_WINNER (AWAY, +2 pts).
    score = await call(base + "/score", admin, { version: score.version, type: "BOWLER", playerId: away.players[1].id }, 201);
    for (let i = 0; i < 10; i++) {
        score = await call(base + "/score", admin, { version: score.version, type: "BALL", runs: 0, wicket: "BOWLED" }, 201);
        if (i < 9) score = await call(base + "/score", admin, { version: score.version, type: "BATTER", playerId: home.players[i + 2].id }, 201);
        if (i === 5) score = await call(base + "/score", admin, { version: score.version, type: "BOWLER", playerId: away.players[2].id }, 201);
    }
    score = await call(base + "/score", admin, {
        version: score.version, type: "NEXT_INNINGS",
        strikerId: away.players[0].id, nonStrikerId: away.players[1].id, bowlerId: home.players[0].id,
    }, 201);
    // MATCH_WINNER must lock once 2nd innings begins.
    assert.ok(!(await call(base + "/leaderboard", fan)).challenge.open.some(o => o.target === "MATCH_WINNER"));
    // Incomplete over (OVER:2:1) when chase finishes mid-over settles as VOID (0 pts).
    await call(base + "/predictions", fan, { target: "OVER:2:1", pick: "6-10" }, 201);
    score = await call(base + "/score", admin, { version: score.version, type: "BALL", runs: 6 }, 201);
    score = await call(base + "/score", admin, { version: score.version, type: "BALL", runs: 4 }, 201);
    assert.equal(score.state.status, "FINISHED");
    const finalBoard = await call(base + "/leaderboard", fan);
    assert.equal(finalBoard.challenge.entries.find(e => e.target === "MATCH_WINNER").correct, true);
    assert.equal(finalBoard.challenge.entries.find(e => e.target === "OVER:2:1").points, 0);
    assert.deepEqual(finalBoard.leaderboard, [{ name: "Test fan", points: 3 }]);

    // Undo match-winning ball -> MATCH_WINNER resets to pending and leaderboard drops back to 1 pt.
    score = await call(base + "/score", admin, { version: score.version, type: "UNDO" }, 201);
    const undoneBoard = await call(base + "/leaderboard", fan);
    assert.equal(undoneBoard.challenge.entries.find(e => e.target === "MATCH_WINNER").settledAt, null);
    assert.deepEqual(undoneBoard.leaderboard, [{ name: "Test fan", points: 1 }]);
    score = await call(base + "/score", admin, { version: score.version, type: "BALL", runs: 4 }, 201);
    assert.deepEqual((await call(base + "/leaderboard", fan)).leaderboard, [{ name: "Test fan", points: 3 }]);
});
