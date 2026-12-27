const { RequestError, requireValue, id } = require("./cricket-validation");
const { attachSetup, presentMatch, teams } = require("./match-setup");
const { startScore, advanceScore } = require("./scoring");
const { settlePredictions } = require("./quiz");

const fields = {
    START: ["setupVersion"],
    BALL: ["runs", "extra", "wicket", "dismissedId", "crossed"],
    BATTER: ["playerId"],
    BOWLER: ["playerId"],
    NEXT_INNINGS: ["strikerId", "nonStrikerId", "bowlerId", "followOn"],
    DECLARE: [], UNDO: [], DRAW: [], ABANDON: [],
};
const latest = matchId => ({ where: { matchId }, orderBy: { version: "desc" } });
const publicScore = row => ({ version: row?.version ?? 0, state: row?.state ?? null });

async function record(tx, matchId, body) {
    const { version, ...action } = body;
    const last = await tx.scoreEvent.findFirst(latest(matchId));
    if ((last?.version ?? 0) !== version) {
        throw new RequestError(409, "Score changed. Check the latest score before continuing.");
    }
    let setupId = last?.setupId;
    let state;
    if (!last) {
        requireValue(action.type === "START", "Start the match first.");
        const fixture = await tx.match.findUniqueOrThrow({ where: { id: matchId }, include: teams });
        const match = await attachSetup(tx, fixture);
        const setup = match.setups[0];
        if (!setup || setup.version !== action.setupVersion) {
            throw new RequestError(409, "Check the latest match setup before starting.");
        }
        setupId = setup.id;
        state = startScore(presentMatch(match), setup.members);
    } else if (action.type === "UNDO") {
        const previous = last.state.undoVersion;
        if (!previous) throw new RequestError(409, "No delivery or ending to undo in this innings.");
        const prior = await tx.scoreEvent.findUniqueOrThrow({
            where: { matchId_version: { matchId, version: previous } }, select: { state: true },
        });
        state = prior.state;
    } else {
        state = advanceScore(last.state, action, version);
        if (action.type === "NEXT_INNINGS") {
            const { number, battingTeamId, bowlingTeamId, strikerId, nonStrikerId, bowlerId } = state.innings.at(-1);
            await tx.innings.create({ data: {
                setupId, number, battingTeamId, bowlingTeamId, strikerId, nonStrikerId, bowlerId,
                overLimit: state.overLimit,
            } });
        }
    }
    return tx.scoreEvent.create({
        data: { matchId, setupId, version: version + 1, action, state, status: state.status },
        select: { version: true, state: true },
    });
}

function addScoreRoutes(router, prisma, admin) {
    const path = "/matches/:id/score";
    router.get(path, async (req, res) => {
        const matchId = id(req.params.id);
        const row = await prisma.scoreEvent.findFirst({ ...latest(matchId), select: { version: true, state: true } });
        if (!row) await prisma.match.findUniqueOrThrow({ where: { id: matchId }, select: { id: true } });
        res.json(publicScore(row));
    });

    router.post(path, admin, async (req, res) => {
        const matchId = id(req.params.id);
        const { version, type } = req.body ?? {};
        requireValue(Number.isInteger(version) && version >= 0 && typeof type === "string" &&
            Object.hasOwn(fields, type), "Provide a scoring action and current version.");
        requireValue(Object.keys(req.body).every(k => ["version", "type", ...fields[type]].includes(k)),
            "Unexpected scoring field.");
        try {
            const saved = await prisma.$transaction(tx => record(tx, matchId, req.body), {
                isolationLevel: "Serializable", timeout: 20000,
            });
            const row = saved.state.innings.at(-1);
            const wicket = type === "BALL" && row.recent.at(-1)?.wicket
                ? { runs: row.runs, wickets: row.wickets } : null;
            await settlePredictions(prisma, null, matchId).catch(() => {});
            req.app.locals.room?.invalidate(matchId);
            req.app.locals.live?.publish(matchId, saved.version, wicket);
            res.status(201).json(saved);
        } catch (error) {
            if (["P2002", "P2034"].includes(error.code)) {
                throw new RequestError(409, "Score changed. Check the latest score before continuing.");
            }
            throw error;
        }
    });
}

module.exports = { addScoreRoutes };
