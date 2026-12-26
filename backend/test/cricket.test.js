const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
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
