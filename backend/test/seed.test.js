const { test } = require("node:test");
const assert = require("node:assert/strict");
const { startFixture } = require("./fixture");
const { seedDemoFixture } = require("../scripts/seed-demo");

test("seedDemoFixture creates two 11-player teams and a READY T10 fixture idempotently", async t => {
    const app = await startFixture(0);
    t.after(() => app.close());

    const first = await seedDemoFixture(app.prisma);
    assert.equal(first.teamsCreated, 2);
    assert.equal(first.playersCreated, 22);
    assert.equal(first.matchCreated, true);
    assert.equal(first.setupCreated, true);

    const second = await seedDemoFixture(app.prisma);
    assert.deepEqual(second, {
        matchId: first.matchId,
        teamsCreated: 0,
        playersCreated: 0,
        matchCreated: false,
        setupCreated: false,
    });

    assert.equal(await app.prisma.team.count(), 2);
    assert.equal(await app.prisma.player.count(), 22);
    assert.equal(await app.prisma.match.count(), 1);
    const setup = await app.prisma.matchSetup.findFirst({
        where: { matchId: first.matchId },
        include: { members: true, innings: true },
    });
    assert.equal(setup.members.length, 22);
    assert.equal(setup.innings.length, 1);
    assert.equal(setup.innings[0].overLimit, 10);
    const match = await app.prisma.match.findUnique({ where: { id: first.matchId } });
    assert.equal(match.format, "T10");
    assert.equal(setup.decision, "BAT");
    assert.equal(setup.tossWinnerId, match.homeTeamId);
    for (const teamId of [match.homeTeamId, match.awayTeamId]) {
        assert.equal(setup.members.filter(m => m.teamId === teamId).length, 11);
    }
    const [opening] = setup.innings;
    assert.equal(opening.battingTeamId, match.homeTeamId);
    assert.equal(opening.bowlingTeamId, match.awayTeamId);
    const players = await app.prisma.player.findMany();
    assert.deepEqual([opening.strikerId, opening.nonStrikerId, opening.bowlerId].map(id =>
        players.find(p => p.id === id).name), ["Aarav Sharma", "Rohan Kulkarni", "Deepak Hooda"]);
    await app.prisma.matchSetup.update({ where: { id: setup.id }, data: { decision: "BOWL" } });
    await assert.rejects(seedDemoFixture(app.prisma), /setup differs/);
});

test("demo seeding rolls back both squads on an occupied team code", async t => {
    const app = await startFixture();
    t.after(() => app.close());
    await app.prisma.team.create({ data: { code: "CRM", city: "Delhi", name: "Other XI" } });
    await assert.rejects(seedDemoFixture(app.prisma), /team name or code/);
    assert.equal(await app.prisma.team.count(), 1);
    assert.equal(await app.prisma.player.count(), 0);
    assert.equal(await app.prisma.match.count(), 0);
});
