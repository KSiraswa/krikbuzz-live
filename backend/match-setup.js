const { TossDecision } = require("@prisma/client");
const { RequestError, requireValue, id } = require("./cricket-validation");

const limits = { T10: 10, T20: 20, ODI: 50, TEST: null };
const latest = { orderBy: { version: "desc" }, take: 1 };
const teams = { homeTeam: true, awayTeam: true };
const memberDetails = { include: { player: { select: { teamId: true, archived: true, name: true } } } };
const matchInclude = {
    ...teams,
    scores: { ...latest, select: { version: true, status: true } },
    setups: {
        ...latest,
        include: {
            members: memberDetails,
            innings: { orderBy: { number: "asc" } },
        },
    },
};

// Keep dependent reads sequential on a transaction's single PostgreSQL connection.
async function attachSetup(tx, match) {
    const setup = await tx.matchSetup.findFirst({
        where: { matchId: match.id }, orderBy: latest.orderBy, include: { members: memberDetails },
    });
    if (setup) setup.innings = await tx.innings.findMany({ where: { setupId: setup.id }, orderBy: { number: "asc" } });
    return { ...match, setups: setup ? [setup] : [] };
}

function presentMatch({ setups, scores, ...match }) {
    const current = setups[0];
    const members = current?.members ?? [];
    const score = scores?.[0] ?? null;
    const valid = score ? members : members.filter(m => !m.player.archived && m.teamId === m.player.teamId);
    const xi = teamId => valid.filter(m => m.teamId === teamId).map(m => m.playerId);
    const review = !score && (valid.length !== members.length || match.homeTeam.archived || match.awayTeam.archived);
    const toss = !review && current?.decision
        ? { winnerId: current.tossWinnerId, decision: current.decision } : null;
    const opening = review ? null : current?.innings[0] ?? null;
    let stage = "SCHEDULED";
    if (members.length) stage = "LINEUPS";
    if (toss) stage = "TOSS";
    if (opening) stage = "READY";
    if (review) stage = "REVIEW";
    if (match.cancelled) stage = "CANCELLED";
    return {
        ...match, score,
        setup: {
            version: current?.version ?? 0, stage: score?.status ?? stage, overLimit: limits[match.format],
            homeXI: xi(match.homeTeamId), awayXI: xi(match.awayTeamId), toss, opening,
        },
    };
}

// Fixture edits retain earlier revisions, but a different team or format needs a new setup.
async function invalidateSetup(tx, match, changes) {
    if (!["homeTeamId", "awayTeamId", "format"].some(key => key in changes && changes[key] !== match[key])) return;
    const last = await tx.matchSetup.findFirst({
        where: { matchId: match.id }, orderBy: latest.orderBy, select: { version: true },
    });
    if (last) {
        await tx.matchSetup.create({ data: { matchId: match.id, version: last.version + 1 } });
    }
}

function lineup(value) {
    requireValue(Array.isArray(value) && value.length === 11, "Select exactly 11 players per team.");
    return value.map(id);
}

function openingInnings(match, selections, winner, decision, opening) {
    const [home, away] = [match.homeTeamId, match.awayTeamId];
    const homeBats = (winner === home) === (decision === "BAT");
    const battingTeamId = homeBats ? home : away;
    const bowlingTeamId = homeBats ? away : home;
    const strikerId = id(opening.strikerId);
    const nonStrikerId = id(opening.nonStrikerId);
    const bowlerId = id(opening.bowlerId);
    requireValue(strikerId !== nonStrikerId && selections.get(strikerId) === battingTeamId &&
        selections.get(nonStrikerId) === battingTeamId, "Choose two different batters from the batting XI.");
    requireValue(selections.get(bowlerId) === bowlingTeamId, "Choose a bowler from the fielding XI.");
    return {
        number: 1, battingTeamId, bowlingTeamId, strikerId, nonStrikerId, bowlerId,
        overLimit: limits[match.format],
    };
}

async function saveSetup(tx, matchId, body) {
    requireValue(body && Number.isInteger(body.version) && body.version >= 0, "Provide the current setup version.");
    requireValue(Object.keys(body).every(k => ["version", "homeXI", "awayXI", "toss", "opening"].includes(k)),
        "Unknown setup field.");
    const match = await tx.match.findUniqueOrThrow({ where: { id: matchId }, include: teams });
    if (match.cancelled || match.homeTeam.archived || match.awayTeam.archived) {
        throw new RequestError(409, "Only active fixtures can be prepared.");
    }
    await requireUnstarted(tx, matchId);
    const last = await tx.matchSetup.findFirst({ where: { matchId }, orderBy: latest.orderBy, select: { version: true } });
    if (body.version !== (last?.version ?? 0)) {
        throw new RequestError(409, "Match setup changed. Reload before saving.");
    }

    const selections = new Map();
    for (const player of lineup(body.homeXI)) selections.set(player, match.homeTeamId);
    for (const player of lineup(body.awayXI)) selections.set(player, match.awayTeamId);
    requireValue(selections.size === 22, "Each player can appear only once.");
    const eligible = await tx.player.findMany({
        where: { id: { in: [...selections.keys()] }, archived: false },
        select: { id: true, teamId: true },
    });
    requireValue(eligible.length === 22 && eligible.every(p => selections.get(p.id) === p.teamId),
        "Select active players from the correct squads.");

    const data = {
        matchId, version: body.version + 1,
        members: { createMany: { data: eligible.map(p => ({ playerId: p.id, teamId: p.teamId })) } },
    };
    if (body.toss != null) {
        const winner = id(body.toss.winnerId);
        requireValue([match.homeTeamId, match.awayTeamId].includes(winner), "Choose a participating team.");
        requireValue(Object.values(TossDecision).includes(body.toss.decision), "Choose bat or bowl.");
        data.tossWinnerId = winner;
        data.decision = body.toss.decision;
    }
    if (body.opening != null) {
        requireValue(data.decision, "Record the toss before preparing the innings.");
        data.innings = { create: openingInnings(match, selections, data.tossWinnerId, data.decision, body.opening) };
    }
    await tx.matchSetup.create({ data });
    return presentMatch(await attachSetup(tx, match));
}

async function requireUnstarted(tx, matchId) {
    if (await tx.scoreEvent.findFirst({ where: { matchId }, select: { version: true } })) {
        throw new RequestError(409, "Scoring has started. The fixture and playing XIs are locked.");
    }
}

function addMatchSetupRoutes(router, prisma, admin) {
    router.get("/matches/:id/setup", async (req, res) => {
        const match = await prisma.match.findUniqueOrThrow({
            where: { id: id(req.params.id) }, include: matchInclude,
        });
        res.json({ match: presentMatch(match) });
    });

    router.put("/matches/:id/setup", admin, async (req, res) => {
        const matchId = id(req.params.id);
        const match = await prisma.$transaction(tx => saveSetup(tx, matchId, req.body), {
            isolationLevel: "Serializable", timeout: 20000,
        });
        res.json({ match });
    });
}

module.exports = { addMatchSetupRoutes, invalidateSetup, matchInclude, presentMatch, attachSetup, teams, requireUnstarted };
