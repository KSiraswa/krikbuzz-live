const { advanceScore, startScore } = require("./scoring");
const { buildReport } = require("./match-reports");

const interval = 2000;
const home = { id: "blue", name: "Kochi Waves", code: "KOC" };
const away = { id: "gold", name: "Jaipur Suns", code: "JAI" };
const players = [
    ["Arun Nair", "Ravi Dev", "Liam Roy", "Rohan Das", "Sam Ali", "Neel Sen", "Ishan Lal", "Alex Rao", "Vihaan Raj", "Noah John", "Ajay Paul"],
    ["Amar Patel", "Dev Mehta", "Adil Khan", "Rishi Shah", "Ben Patel", "Aditya Jain", "Karan Pal", "Nitin Verma", "Aarav Rana", "Kunal Singh", "Jay Anand"],
].flatMap((names, i) => names.map((name, n) => ({
    teamId: i ? away.id : home.id, playerId: (i ? "j" : "k") + n, player: { name },
})));
const opening = { battingTeamId: home.id, strikerId: "k0", nonStrikerId: "k1", bowlerId: "j6" };
const fixture = {
    id: "demo", homeTeam: home, awayTeam: away, homeTeamId: home.id, awayTeamId: away.id,
    format: "T10", venue: "Live simulation", cancelled: false, demo: true,
    setup: { stage: "READY", version: 1, overLimit: 10, homeXI: [], awayXI: [], opening },
};

// A recorded match loops against a persistent clock. The sequence never resets
// and idle demo playback needs no periodic database writes.
function makeActions() {
    const pattern = [1, 4, 0, 2, 1, "WIDE", 0, 6, 1, "OUT", 4, 0, 2, "NO_BALL", 1, 0, 1, 2, 0, 4, 1, 1, 0, 2];
    return Array.from({ length: 160 }, (_, i) => {
        const v = pattern[i % pattern.length];
        if (v === "OUT") return { type: "BALL", runs: 0, wicket: "BOWLED" };
        if (typeof v === "string") return { type: "BALL", runs: 0, extra: v };
        return { type: "BALL", runs: v };
    });
}

function compile(actions) {
    let state = startScore(fixture, players);
    const events = [];
    const frames = [];
    function record(type, version) {
        const row = state.innings.at(-1);
        events.push({
            type, version, number: row.number, balls: row.balls, runs: row.runs, wickets: row.wickets,
            striker: row.strikerId, partner: row.nonStrikerId, ball: row.recent.at(-1),
        });
    }
    function select(action) {
        state = advanceScore(state, action, frames.length);
        record(action.type, frames.length);
    }
    record("START", 0);
    for (const action of actions) {
        if (state.status === "FINISHED") break;
        if (state.status === "BREAK") {
            select({ type: "NEXT_INNINGS", strikerId: "j0", nonStrikerId: "j1", bowlerId: "k6" });
        }
        const row = state.innings.at(-1);
        if (!row.strikerId || !row.nonStrikerId) {
            const next = players.find(p => p.teamId === row.battingTeamId && !row.batters[p.playerId]);
            select({ type: "BATTER", playerId: next.playerId });
        }
        if (!row.bowlerId) {
            const prefix = row.number === 1 ? "j" : "k";
            select({ type: "BOWLER", playerId: prefix + (6 + Math.floor(row.balls / 6) % 5) });
        }
        state = advanceScore(state, action, frames.length);
        record("BALL", frames.length + 1);
        const report = buildReport(structuredClone(state), events);
        frames.push({ state, report });
    }
    if (state.status !== "FINISHED") throw new Error("Incomplete demo recording");
    return frames;
}

function createDemo(prisma, clock = Date.now) {
    let pending, frames, start, advances, last = 0;
    async function load() {
        const stream = await prisma.demoStream.upsert({
            where: { id: "demo" }, update: {},
            create: { id: "demo", actions: makeActions(), startedAt: new Date(clock()) },
        });
        start = stream.startedAt.getTime();
        advances = stream.advances;
        frames = compile(stream.actions);
    }
    function ready() {
        return pending ??= load().catch(error => { pending = null; throw error; });
    }
    function version() {
        if (!frames) return 0;
        last = Math.max(last, 1 + Math.floor((clock() - start) / interval) + advances);
        return last;
    }
    function frame(seq) { return frames[(seq - 1) % frames.length]; }
    function ball(seq) {
        const { report } = frame(seq);
        const row = report.innings.at(-1);
        const delivery = row.deliveries[0];
        return {
            ...delivery, type: "ball", matchId: "demo", seq, version: seq, innings: row.number,
            cycle: Math.ceil(seq / frames.length), status: report.status, result: report.result,
            commentary: delivery.text,
        };
    }
    async function score(details = false) {
        await ready();
        const seq = version();
        const current = frame(seq);
        if (!details) return { version: seq, state: current.state };
        const state = structuredClone(current.report);
        const offset = seq - 1 - (seq - 1) % frames.length;
        for (const row of state.innings) for (const d of row.deliveries) d.version += offset;
        return { version: seq, state };
    }
    async function match() {
        const { version, state } = await score();
        const status = state.status;
        return { ...fixture, startsAt: new Date(start), score: { version, status },
            setup: { ...fixture.setup, stage: status } };
    }
    async function card() {
        const { version, state } = await score();
        return {
            id: "demo", demo: true, format: fixture.format, venue: fixture.venue, startsAt: new Date(start),
            homeTeamId: home.id, awayTeamId: away.id, homeName: home.name, awayName: away.name,
            homeCode: home.code, awayCode: away.code, version, result: state.result, status: state.status,
            updatedAt: new Date(start + (version - advances - 1) * interval),
            innings: state.innings.map(i => ({ teamId: i.battingTeamId, runs: i.runs, wickets: i.wickets,
                balls: i.balls, target: i.target })),
        };
    }
    async function advance() {
        await ready();
        const updated = await prisma.demoStream.update({ where: { id: "demo" }, data: { advances: { increment: 1 } } });
        advances = Math.max(advances, updated.advances);
        return ball(version());
    }
    return { ready, version, ball, match, score, card, advance };
}

module.exports = { createDemo, compile, makeActions };
