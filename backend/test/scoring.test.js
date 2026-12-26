const { test } = require("node:test");
const assert = require("node:assert/strict");
const { advanceScore, startScore } = require("../scoring");

function setup(format = "T20", overLimit = 20) {
    const sides = ["a", "b"].map(id => ({ id, name: id.toUpperCase() }));
    const members = sides.flatMap(t => Array.from({ length: 11 }, (_, i) => ({
        teamId: t.id, playerId: t.id + i, player: { name: t.id + i },
    })));
    return startScore({
        format, homeTeam: sides[0], awayTeam: sides[1],
        setup: { stage: "READY", overLimit, opening: {
            battingTeamId: "a", strikerId: "a0", nonStrikerId: "a1", bowlerId: "b0",
        } },
    }, members);
}
const ball = (state, runs = 0, data = {}) => advanceScore(state, { type: "BALL", runs, ...data }, 1);
const row = state => state.innings.at(-1);
const next = (state, batting, followOn = false) => advanceScore(state, {
    type: "NEXT_INNINGS", followOn, strikerId: batting + 0, nonStrikerId: batting + 1,
    bowlerId: batting === "a" ? "b0" : "a0",
}, 1);

test("penalties, byes, free hit and strike changes use completed runs", () => {
    let s = ball(setup(), 1, { extra: "WIDE" });
    assert.equal(row(s).strikerId, "a1");
    s = ball(s, 4, { extra: "NO_BALL" });
    assert.equal(row(s).balls, 0);
    assert.equal(row(s).batters.a1.runs, 4);
    assert.equal(row(s).runs, 7);
    s = ball(s, 0, { extra: "WIDE" });
    assert.throws(() => ball(s, 0, { wicket: "BOWLED" }));
    s = ball(s, 1, { extra: "LEG_BYE" });
    s = ball(s, 2, { extra: "BYE" });
    s = ball(s, 2, { extra: "NO_BALL_BYE" });
    assert.equal(row(s).balls, 2);
    assert.equal(row(s).runs, 14);
    assert.deepEqual(row(s).extras, { wides: 3, noBalls: 2, byes: 4, legByes: 1 });
    assert.equal(row(s).bowlers.b0.runs, 9);
    assert.equal(row(s).strikerId, "a0");
});

test("over-end wicket requires an eligible batter and a different bowler", () => {
    let s = setup();
    for (let i = 0; i < 5; i++) s = ball(s);
    s = ball(s, 0, { wicket: "CAUGHT" });
    assert.equal(row(s).strikerId, "a1");
    assert.equal(row(s).nonStrikerId, null);
    assert.equal(row(s).bowlerId, null);
    assert.throws(() => ball(s, 1));
    assert.throws(() => advanceScore(s, { type: "BATTER", playerId: "a0" }));
    assert.throws(() => advanceScore(s, { type: "BOWLER", playerId: "b0" }));
    s = advanceScore(s, { type: "BATTER", playerId: "a2" });
    s = advanceScore(s, { type: "BOWLER", playerId: "b2" });
    assert.equal(row(s).nonStrikerId, "a2");
    assert.equal(row(s).bowlers.b0.wickets, 1);
    assert.equal(row(s).bowlerId, "b2");
});

test("run out can dismiss either end without crediting the bowler", () => {
    const s = ball(setup(), 1, { wicket: "RUN_OUT", dismissedId: "a1", crossed: true });
    assert.equal(row(s).strikerId, "a0");
    assert.equal(row(s).nonStrikerId, null);
    assert.equal(row(s).bowlers.b0.wickets, 0);
    assert.throws(() => ball(setup(), 0, { extra: "WIDE", wicket: "LBW" }));
    assert.throws(() => ball(setup(), 7));
});

function allOut(state) {
    let s = state;
    for (let i = 0; i < 10; i++) {
        s = ball(s, 0, { wicket: "BOWLED" });
        if (i === 9) break;
        s = advanceScore(s, { type: "BATTER", playerId: row(s).battingTeamId + (i + 2) });
        if (!row(s).bowlerId) s = advanceScore(s, { type: "BOWLER", playerId: row(s).bowlingTeamId + 1 });
    }
    return s;
}

test("all out, second innings target, chase, defence, tie and result lock", () => {
    let s = allOut(ball(setup(), 2));
    assert.equal(s.status, "BREAK");
    assert.throws(() => ball(s));
    s = next(s, "b");
    assert.equal(row(s).target, 3);
    const won = ball(s, 4);
    assert.equal(won.result, "B won by 10 wickets");
    assert.throws(() => ball(won));
    assert.equal(allOut(s).result, "A won by 2 runs");
    assert.equal(allOut(ball(s, 2)).result, "Match tied");
});

test("T10 closes at 60 legal balls and caps bowlers at two overs", () => {
    let s = setup("T10", 10);
    for (let over = 0; over < 10; over++) {
        if (over === 7) assert.throws(() => advanceScore(s, { type: "BOWLER", playerId: "b0" }), /limit/);
        if (over) s = advanceScore(s, { type: "BOWLER", playerId: "b" + over % 5 });
        s = ball(s, 0, { extra: "WIDE" });
        for (let i = 0; i < 6; i++) s = ball(s);
    }
    assert.equal(row(s).runs, 10);
    assert.equal(row(s).balls, 60);
    assert.equal(s.status, "BREAK");
    assert.throws(() => next(s, "b", true));
});

test("Test declarations, aggregate target, draw and innings win", () => {
    const declare = s => advanceScore(s, { type: "DECLARE" }, 1);
    assert.throws(() => declare(setup()));
    let s = next(declare(ball(setup("TEST", null), 4)), "b");
    assert.equal(row(s).target, null);
    s = next(declare(ball(s, 6)), "a");
    assert.equal(declare(s).result, "B won by an innings and 2 runs");
    s = next(declare(ball(s, 4)), "b");
    assert.equal(row(s).target, 3);
    assert.equal(ball(s, 3).status, "FINISHED");
    assert.equal(advanceScore(s, { type: "DRAW" }).result, "Match drawn");
});

test("five-day Test follow-on reverses the last two batting teams", () => {
    let s = setup("TEST", null);
    for (let i = 0; i < 34; i++) s = ball(s, 6, { extra: "NO_BALL" });
    s = next(advanceScore(s, { type: "DECLARE" }, 35), "b");
    s = allOut(s);
    assert.equal(s.followOnAvailable, true);
    s = next(s, "b", true);
    assert.equal(row(s).battingTeamId, "b");
    assert.equal(allOut(s).result, "A won by an innings and 238 runs");
});
