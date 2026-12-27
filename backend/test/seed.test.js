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
});
