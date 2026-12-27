const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { once } = require("node:events");
const WebSocket = require("ws");
const { startFixture } = require("./fixture");
const { setFirstAdmin } = require("../scripts/first-admin");

let app, admin, fan;
async function api(path, status, { method = "GET", token = admin, body } = {}) {
    const response = await fetch(app.url + "/api/" + path, {
        method,
        headers: {
            ...(token && { Authorization: "Bearer " + token }),
            "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
    });
    assert.equal(response.status, status, method + " " + path);
    return response.json();
}
const post = (path, body, status = 201) => api(path, status, { method: "POST", body });
const patch = (path, body, status = 200) => api(path, status, { method: "PATCH", body });
const makeTeam = async code => (await post("teams", { name: "Team " + code, city: "Pune", code })).team;

before(async () => {
    app = await startFixture();
    const signup = email => post("auth/signup", { name: "Test", email, password: randomUUID() });
    const manager = await signup("manager@example.org");
    await setFirstAdmin(app.prisma, manager.user.email);
    admin = manager.token;
    fan = (await signup("fan@example.org")).token;
});
after(async () => { await app?.close(); });

test("first-admin setup cannot promote a second account", async () => {
    await assert.rejects(setFirstAdmin(app.prisma, "fan@example.org"), /Admin already exists/);
    await api("auth/admin", 403, { token: fan });
});

test("every collection requires authentication and only Admin can write", async () => {
    for (const path of ["teams", "players", "matches"]) {
        await api(path, 401, { token: null });
        await api(path, 200, { token: fan });
        await api(path, 403, { token: fan, method: "POST", body: {} });
        await api(path + "/" + randomUUID(), 403, { token: fan, method: "PATCH", body: {} });
        await api(path + "/bad-id", 400);
        await api(path + "/" + randomUUID(), 404);
        await post(path, { unexpected: "ignored?" }, 400);
    }
});

test("teams normalize names and codes, reject duplicates and support restoration", async () => {
    const team = await makeTeam("abc");
    assert.equal(team.code, "ABC");
    await post("teams", { code: "DEF", city: "Delhi", name: " team  ABC " }, 409);
    await post("teams", { code: "abc", city: "Delhi", name: "Other team" }, 409);
    await post("teams", { code: "@@", city: "Delhi", name: "Invalid" }, 400);
    const path = "teams/" + team.id;
    await patch(path, { archived: true });
    await api(path + "?includeArchived=true", 404, { token: fan });
    assert.equal((await api(path + "?includeArchived=true", 200)).team.archived, true);
    await patch(path, { archived: false, city: "Delhi" });
    assert.equal((await api(path, 200, { token: fan })).team.city, "Delhi");
});

test("squads support transfers, unique active jerseys and safe archiving", async () => {
    const a = await makeTeam("BLUE");
    const b = await makeTeam("GOLD");
    const data = { name: "Rae", role: "BOWLER", teamId: a.id, jerseyNumber: 0 };
    const { player } = await post("players", data);
    await post("players", { ...data, name: "Sam" }, 409);
    await post("players", { ...data, jerseyNumber: -1 }, 400);
    await post("players", { ...data, role: "ADMIN" }, 400);
    await post("players", { ...data, teamId: randomUUID() }, 409);
    await patch("teams/" + a.id, { archived: true }, 409);
    await patch("players/" + player.id, { teamId: b.id, role: "ALL_ROUNDER" });
    const roster = await api("players?teamId=" + b.id, 200, { token: fan });
    assert.equal(roster.players[0].role, "ALL_ROUNDER");
    assert.equal((await api("teams/" + b.id, 200)).team.players[0].id, player.id);
    await patch("players/" + player.id, { archived: true });
    await api("players/" + player.id, 404, { token: fan });
    const replacement = await post("players", { ...data, teamId: b.id, name: "Sam" });
    await patch("players/" + player.id, { archived: false }, 409);
    await patch("players/" + replacement.player.id, { jerseyNumber: null });
    await patch("players/" + player.id, { archived: false });
    await patch("teams/" + a.id, { archived: true });
    await post("players", data, 409);
});

test("fixtures require active, distinct teams, valid times and a free slot", async () => {
    const home = await makeTeam("RED");
    const away = await makeTeam("GREEN");
    const other = await makeTeam("BLACK");
    const data = { homeTeamId: home.id, awayTeamId: away.id, venue: "Oval", format: "T20",
        startsAt: "2099-04-01T18:30:00+05:30" };
    await post("matches", { ...data, awayTeamId: home.id }, 400);
    await post("matches", { ...data, startsAt: "2099-02-30T12:00:00Z" }, 400);
    await post("matches", { ...data, startsAt: "2099-04-01T10:00" }, 400);
    await post("matches", { ...data, format: "invalid" }, 400);
    const { match } = await post("matches", data);
    assert.equal(match.startsAt, "2099-04-01T13:00:00.000Z");
    const conflict = { ...data, homeTeamId: away.id, awayTeamId: other.id };
    await post("matches", conflict, 409);
    await patch("teams/" + away.id, { archived: true }, 409);
    const path = "matches/" + match.id;
    await patch(path, { cancelled: true });
    await post("matches", conflict);
    await patch(path, { cancelled: false }, 409);
    await patch(path, { cancelled: false, startsAt: "2099-04-03T13:00:00Z" });
    const schedule = await api("matches?teamId=" + away.id, 200, { token: fan });
    assert.equal(schedule.matches.length, 2);
    assert.equal(schedule.matches[1].id, match.id);
    assert.equal((await api(path, 200)).match.homeTeam.code, "RED");
});

async function fixture(code, format = "T20") {
    const home = await makeTeam(code + "A");
    const away = await makeTeam(code + "B");
    async function squad(team) {
        const players = Array.from({ length: 12 }, (_, i) => ({
            teamId: team.id, name: team.code + " Player " + i, jerseyNumber: i, role: "BATTER",
        }));
        const rows = await app.prisma.player.createManyAndReturn({ data: players });
        return rows.map(p => p.id);
    }
    const a = await squad(home);
    const b = await squad(away);
    const { match } = await post("matches", {
        homeTeamId: home.id, awayTeamId: away.id, format, venue: "Oval", startsAt: "2099-05-01T10:00:00Z",
    });
    const path = "matches/" + match.id + "/setup";
    const lineups = { version: 0, homeXI: a.slice(0, 11), awayXI: b.slice(0, 11) };
    const toss = { winnerId: away.id, decision: "BOWL" };
    const opening = { strikerId: a[0], nonStrikerId: a[1], bowlerId: b[0] };
    const save = (body, status = 200, token = admin) => api(path, status, { method: "PUT", token, body });
    return { match, path, lineups, toss, opening, save, a, b };
}

test("Admin prepares a fixture in three stages, fans can read it, stale saves fail", async () => {
    const { path, lineups, toss, opening, save } = await fixture("PLAN");
    await save(lineups, 401, null);
    await save(lineups, 403, fan);
    assert.equal((await save(lineups)).match.setup.stage, "LINEUPS");
    await save(lineups, 409);
    assert.equal((await save({ ...lineups, toss, version: 1 })).match.setup.stage, "TOSS");
    const { match } = await save({ ...lineups, toss, opening, version: 2 });
    assert.equal(match.setup.stage, "READY");
    assert.equal(match.setup.opening.battingTeamId, match.homeTeamId);
    assert.equal(match.setup.opening.bowlingTeamId, match.awayTeamId);
    assert.equal(match.setup.opening.overLimit, 20);
    assert.equal((await api(path, 200, { token: fan })).match.setup.version, 3);
    assert.equal(await app.prisma.matchSetup.count({ where: { matchId: match.id } }), 3);
});

test("setup rejects invalid XIs, toss and opening players without partial writes", async () => {
    const { lineups, toss, opening, save, a, b, path } = await fixture("CHECK");
    const full = { ...lineups, toss, opening };
    for (const change of [
        { homeXI: a }, { homeXI: a.slice(0, 10) }, { homeXI: [...a.slice(0, 10), a[0]] },
        { awayXI: [...b.slice(0, 10), a[0]] }, { homeXI: [...a.slice(0, 10), b[11]] },
        { toss: null }, { toss: { ...toss, winnerId: randomUUID() } }, { toss: { ...toss, decision: "WIN" } },
        { opening: { ...opening, nonStrikerId: a[0] } }, { opening: { ...opening, bowlerId: a[2] } },
        { opening: { ...opening, strikerId: a[11] } }, { stage: "READY" },
    ]) await save({ ...full, ...change }, 400);
    await patch("players/" + a[0], { archived: true });
    await save(full, 400);
    assert.equal((await api(path, 200)).match.setup.version, 0);
});

test("transfers flag lineups, cancellation blocks changes, format edits retain prior revisions", async () => {
    const { match, lineups, toss, opening, save, path, a } = await fixture("MOVE", "TEST");
    const full = { ...lineups, toss, opening };
    assert.equal((await save(full)).match.setup.opening.overLimit, null);
    await patch("players/" + a[0], { teamId: match.awayTeamId, jerseyNumber: null });
    const review = (await api(path, 200)).match.setup;
    assert.equal(review.stage, "REVIEW");
    assert.equal(review.opening, null);
    assert.equal(review.homeXI.length, 10);
    await patch("matches/" + match.id, { cancelled: true });
    await save({ ...full, version: 1 }, 409);
    const changed = await patch("matches/" + match.id, { cancelled: false, format: "ODI" });
    assert.equal(changed.match.setup.stage, "SCHEDULED");
    assert.equal(changed.match.setup.version, 2);
    await save({ ...full, version: 1 }, 409);
    assert.equal(await app.prisma.matchSetup.count({ where: { matchId: match.id } }), 2);
});

test("away team choosing to bat sets the correct ODI opening innings", async () => {
    const { lineups, toss, save, a, b } = await fixture("ODI", "ODI");
    const result = await save({
        ...lineups, toss: { ...toss, decision: "BAT" },
        opening: { strikerId: b[0], nonStrikerId: b[1], bowlerId: a[0] },
    });
    const { opening } = result.match.setup;
    assert.equal(opening.battingTeamId, result.match.awayTeamId);
    assert.equal(opening.overLimit, 50);
});

async function readyFixture(code) {
    const { match, save, lineups, toss, opening, a, b } = await fixture(code);
    const path = "matches/" + match.id + "/score";
    const start = { type: "START", setupVersion: 1, version: 0 };
    await post(path, start, 409);
    await save({ ...lineups, toss, opening });
    return { path, match, start, save, lineups, a, b };
}

test("committed scores notify authenticated viewers, edits lock, undo retains history", { timeout: 15000 }, async t => {
    const { path, match, start, save, lineups } = await readyFixture("WS");
    await api(path, 401, { token: null });
    await api(path, 403, { token: fan, method: "POST", body: start });
    const socket = new WebSocket(app.url.replace("http:", "ws:") + "/api/live");
    t.after(() => socket.terminate());
    await once(socket, "open");
    socket.send(JSON.stringify({ token: fan, matchId: match.id }));
    assert.equal(JSON.parse((await once(socket, "message"))[0]).type, "SUBSCRIBED");
    const notification = once(socket, "message");
    await post(path, start);
    assert.deepEqual(JSON.parse((await notification)[0]), { type: "SCORE", matchId: match.id, version: 1 });
    await save({ ...lineups, version: 1 }, 409);
    await patch("matches/" + match.id, { cancelled: true }, 409);
    const ball = { type: "BALL", version: 1, runs: 4 };
    const scored = await post(path, ball);
    await post(path, ball, 409);
    assert.equal(scored.state.innings[0].runs, 4);
    assert.equal((await api(path, 200, { token: fan })).version, 2);
    const url = "matches/" + match.id;
    const { balls } = await api(url + "/balls?since=1", 200, { token: fan });
    assert.deepEqual(balls.map(b => [b.type, b.seq, b.total]), [["ball", 2, 4]]);
    const { answer } = await api(url + "/ask", 200, { token: fan, method: "POST", body: { question: "Score" } });
    assert.match(answer, /4\/0/);
    const undone = await post(path, { type: "UNDO", version: 2 });
    assert.equal(undone.state.innings[0].balls, 0);
    assert.equal(undone.version, 3);
    assert.deepEqual((await api(url + "/balls?since=0", 200, { token: fan })).balls, []);
    await post(path, { type: "UNDO", version: 3 }, 409);
    assert.equal(await app.prisma.scoreEvent.count({ where: { matchId: match.id } }), 3);
    assert.equal((await api("matches/" + match.id, 200)).match.setup.stage, "LIVE");
});

test("match centre receives only revision notices across fixtures", { timeout: 15000 }, async t => {
    const first = await readyFixture("WCA");
    const second = await readyFixture("WCB");
    const socket = new WebSocket(app.url.replace("http:", "ws:") + "/api/live");
    t.after(() => socket.terminate());
    await once(socket, "open");
    socket.send(JSON.stringify({ token: fan, matchId: "all" }));
    assert.equal(JSON.parse((await once(socket, "message"))[0]).type, "SUBSCRIBED");
    for (const { path, match, start } of [first, second]) {
        const notice = once(socket, "message");
        await post(path, start);
        assert.deepEqual(JSON.parse((await notice)[0]), { type: "SCORE", matchId: match.id, version: 1 });
    }
});

test("websocket rejects invalid sessions", { timeout: 5000 }, async () => {
    for (const matchId of [randomUUID(), "all"]) {
        const socket = new WebSocket(app.url.replace("http:", "ws:") + "/api/live");
        await once(socket, "open");
        socket.send(JSON.stringify({ token: "invalid", matchId }));
        assert.equal((await once(socket, "close"))[0], 1008);
    }
});

test("two scorers posting the same revision only commit one delivery", async () => {
    const { path, start } = await readyFixture("RACE");
    await post(path, start);
    const responses = await Promise.all([4, 6].map(runs => fetch(app.url + "/api/" + path, {
        method: "POST",
        headers: { Authorization: "Bearer " + admin, "Content-Type": "application/json" },
        body: JSON.stringify({ version: 1, type: "BALL", runs }),
    })));
    assert.deepEqual(responses.map(r => r.status).sort(), [201, 409]);
    const score = await api(path, 200, { token: fan });
    assert.equal(score.version, 2);
    assert.equal(score.state.innings[0].balls, 1);
    assert.ok([4, 6].includes(score.state.innings[0].runs));
});

test("live API persists the innings break, next openers and winning result", async () => {
    const { path, start, a, b, match } = await readyFixture("WIN");
    let score = await post(path, start);
    async function act(action) {
        score = await post(path, { version: score.version, ...action });
    }
    for (let i = 0; i < 10; i++) {
        await act({ type: "BALL", runs: 0, wicket: "LBW" });
        if (i < 9) await act({ type: "BATTER", playerId: a[i + 2] });
        if (i === 5) await act({ type: "BOWLER", playerId: b[1] });
    }
    assert.equal(score.state.status, "BREAK");
    await act({ type: "NEXT_INNINGS", strikerId: b[0], nonStrikerId: b[1], bowlerId: a[1] });
    const second = await app.prisma.innings.findFirst({ where: { number: 2, setup: { matchId: match.id } } });
    assert.equal(second.strikerId, b[0]);
    await act({ type: "BALL", runs: 0, extra: "WIDE" });
    assert.equal(score.state.status, "FINISHED");
    assert.equal(score.state.result, "Team WINB won by 10 wickets");
    const report = await api("matches/" + match.id + "/report", 200, { token: fan });
    assert.equal(report.state.innings[0].falls.length, 10);
    assert.equal(report.state.innings[0].battingOrder.length, 11);
    assert.equal(report.state.innings[0].bowlers[b[0]].maidens, 1);
    assert.equal(report.state.innings[1].deliveries[0].extra, "WIDE");
    const centre = await api("match-centre", 200, { token: fan });
    const result = centre.matches.find(row => row.id === match.id);
    assert.equal(result.status, "FINISHED");
    assert.equal(result.result, score.state.result);
    assert.equal(result.innings[1].target, 1);
    assert.equal(result.innings[1].runs, 1);
    assert.ok(!result.state && !result.innings[0].batters);
    await act({ type: "UNDO" });
    assert.equal(score.state.status, "LIVE");
    assert.equal(score.state.innings[1].runs, 0);
    const updated = await api("match-centre", 200, { token: fan });
    assert.equal(updated.matches.find(row => row.id === match.id).status, "LIVE");
});

test("match reports enforce access and distinguish missing and unstarted fixtures", async () => {
    const { match } = await readyFixture("PRE");
    const report = "matches/" + match.id + "/report";
    await api("match-centre", 401, { token: null });
    await api(report, 401, { token: null });
    await api("matches/invalid/report", 400);
    await api("matches/" + randomUUID() + "/report", 404);
    assert.deepEqual(await api(report, 200, { token: fan }), { version: 0, state: null });
    const { matches } = await api("match-centre", 200, { token: fan });
    assert.deepEqual(matches.find(item => item.id === match.id).innings, []);
});

test("reports preserve delivery order, correct extras and remove undone branches", async () => {
    const { path, match, start, a, b } = await readyFixture("CARD");
    let score = await post(path, start);
    async function act(action) {
        score = await post(path, { version: score.version, ...action });
    }
    const report = () => api("matches/" + match.id + "/report", 200, { token: fan });
    await act({ type: "BALL", runs: 0, extra: "WIDE" });
    await act({ type: "BALL", runs: 4, extra: "NO_BALL" });
    await act({ type: "BALL", runs: 0 });
    await act({ type: "BALL", runs: 0, wicket: "BOWLED" });
    await act({ type: "BATTER", playerId: a[2] });
    assert.equal((await report()).state.innings[0].falls[0].playerId, a[0]);
    await act({ type: "UNDO" });
    await act({ type: "UNDO" });
    await act({ type: "BALL", runs: 6 });
    await act({ type: "BALL", runs: 1, wicket: "RUN_OUT", dismissedId: a[1] });
    await act({ type: "BATTER", playerId: a[3] });
    const data = await report();
    assert.equal(data.version, score.version);
    const row = data.state.innings[0];
    assert.deepEqual(row.battingOrder, [a[0], a[1], a[3]]);
    assert.deepEqual(row.deliveries.map(d => d.label), ["0.2", "0.1", "0.1", "0.1"]);
    assert.deepEqual(row.deliveries.map(d => d.legal), [true, true, false, false]);
    assert.ok(row.deliveries.every(d => d.over === 1));
    assert.equal(row.deliveries[1].boundary, true);
    assert.match(row.deliveries[2].text, /no-ball, FOUR/);
    assert.equal(row.falls.length, 1);
    assert.equal(row.falls[0].playerId, a[1]);
    assert.equal(row.bowlers[b[0]].wickets, 0);
    assert.equal(row.bowlers[b[0]].wides, 1);
    assert.equal(row.bowlers[b[0]].noBalls, 1);
    assert.equal(row.bowlers[b[0]].dots ?? 0, 0);
    for (let i = 0; i < 4; i++) await act({ type: "BALL", runs: 0 });
    await act({ type: "BOWLER", playerId: b[1] });
    for (let i = 0; i < 6; i++) await act({ type: "BALL", runs: 0 });
    const long = (await report()).state.innings[0];
    assert.equal(long.deliveries.length, 14);
    assert.equal(long.deliveries[0].label, "1.6");
    assert.equal(long.deliveries[0].over, 2);
    assert.equal(long.bowlers[b[1]].maidens, 1);
    assert.equal(long.bowlers[b[1]].dots, 6);
});
