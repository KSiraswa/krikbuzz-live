const { id } = require("./cricket-validation");
const language = require("./language");

const dismissal = {
    BOWLED: "bowled", CAUGHT: "caught", LBW: "lbw", STUMPED: "stumped",
    HIT_WICKET: "hit wicket", RUN_OUT: "run out",
};

function describe(ball, names) {
    const { runs, extra, total, wicket, dismissedId } = ball;
    const parts = [];
    if (extra === "WIDE") parts.push(total === 1 ? "wide" : total + " wides");
    if (extra.startsWith("NO_BALL")) parts.push("no-ball");
    if (extra.endsWith("BYE")) {
        const kind = extra.includes("LEG") ? "leg bye" : "bye";
        parts.push(runs + " " + kind + (runs === 1 ? "" : "s"));
    } else if (extra !== "WIDE" && runs) {
        parts.push(runs === 4 ? "FOUR" : runs === 6 ? "SIX" : runs + (runs === 1 ? " run" : " runs"));
    }
    if (wicket) parts.push("OUT! " + names.get(dismissedId) + " " + dismissal[wicket]);
    return names.get(ball.bowlerId) + " to " + names.get(ball.strikerId) + ", " + (parts.join(", ") || "no run") + ".";
}

// An undo restores the previous snapshot's undoVersion, including when a scorer
// already picked a replacement. Rebuild only the actions on the current branch.
function activeEvents(events) {
    const active = [];
    let target;
    for (const event of events) {
        if (event.type === "UNDO") {
            while (active.length && active.at(-1).version > target) active.pop();
        } else {
            active.push(event);
        }
        target = event.undoVersion;
    }
    return active;
}

function buildReport(state, events) {
    const names = new Map(state.teams.flatMap(t => t.players.map(p => [p.id, p.name])));
    const details = state.innings.map(() => ({
        battingOrder: new Set(), bowlingOrder: new Set(), falls: [], deliveries: [], overs: new Map(),
    }));
    for (const event of activeEvents(events)) {
        const { number, type, ball, version, runs, wickets, balls } = event;
        const info = details[number - 1];
        if (["START", "NEXT_INNINGS", "BATTER"].includes(type)) {
            info.battingOrder.add(event.striker);
            info.battingOrder.add(event.partner);
        }
        if (type !== "BALL") continue;
        info.bowlingOrder.add(ball.bowlerId);
        const legal = ball.extra !== "WIDE" && !ball.extra.startsWith("NO_BALL");
        const label = ball.over + "." + (balls - ball.over * 6 + (legal ? 0 : 1));
        const figures = info.overs.get(ball.over) ?? { bowler: ball.bowlerId, legal: 0, conceded: 0 };
        if (legal) figures.legal++;
        figures.conceded += ball.extra.endsWith("BYE") ? Number(!legal) : ball.total;
        info.overs.set(ball.over, figures);
        const stats = state.innings[number - 1].bowlers[ball.bowlerId];
        if (ball.extra === "WIDE") stats.wides = (stats.wides ?? 0) + ball.total;
        if (ball.extra.startsWith("NO_BALL")) stats.noBalls = (stats.noBalls ?? 0) + 1;
        if (legal && !ball.total) stats.dots = (stats.dots ?? 0) + 1;
        if (ball.wicket) {
            const out = state.innings[number - 1].batters[ball.dismissedId];
            out.dismissal = dismissal[ball.wicket] +
                (ball.wicket === "RUN_OUT" ? "" : " b " + names.get(ball.bowlerId));
            info.falls.push({ playerId: ball.dismissedId, runs, wickets, label });
        }
        const description = describe(ball, names);
        // The factual description is available even when the local model fails.
        let text = description;
        try {
            const line = language.commentary(ball, label, { runs, wickets, balls, target: state.innings[number - 1].target }, description);
            if (typeof line === "string" && line.trim() && !/[\r\n]/.test(line)) text = line;
        } catch {
            // Never discard an otherwise valid delivery because of commentary.
        }
        info.deliveries.push({
            version, label, over: ball.over + 1, legal, runs, wickets, balls, total: ball.total, extra: ball.extra,
            wicket: ball.wicket, boundary: ["NONE", "NO_BALL"].includes(ball.extra) && [4, 6].includes(ball.runs),
            batter: names.get(ball.strikerId), bowler: names.get(ball.bowlerId), text,
        });
    }
    for (const row of state.innings) {
        const info = details[row.number - 1];
        for (const over of info.overs.values()) {
            if (over.legal === 6 && !over.conceded) {
                const stats = row.bowlers[over.bowler];
                stats.maidens = (stats.maidens ?? 0) + 1;
            }
        }
        row.battingOrder = [...info.battingOrder];
        row.bowlingOrder = [...info.bowlingOrder];
        row.falls = info.falls;
        row.deliveries = info.deliveries.reverse();
    }
    return state;
}

async function matchReport(prisma, matchId) {
    const current = await prisma.scoreEvent.findFirst({
        where: { matchId }, orderBy: { version: "desc" }, select: { version: true, state: true },
    });
    if (!current) {
        await prisma.match.findUniqueOrThrow({ where: { id: matchId }, select: { id: true } });
        return { version: 0, state: null };
    }

    // Pin the projection to the same revision. Only fetch one delivery per event,
    // not every copy of the cumulative innings and frozen squad snapshots.
    const events = await prisma.$queryRaw`
        SELECT "version", action->>'type' AS type, (state->>'undoVersion')::int AS "undoVersion",
               (i->>'number')::int AS number, i->>'strikerId' AS striker, i->>'nonStrikerId' AS partner,
               (i->>'runs')::int AS runs, (i->>'wickets')::int AS wickets, (i->>'balls')::int AS balls,
               CASE WHEN action->>'type' = 'BALL' THEN i->'recent'->-1 END AS ball
        FROM "ScoreEvent" CROSS JOIN LATERAL (SELECT state->'innings'->-1 AS i) current_innings
        WHERE "matchId" = ${matchId}::uuid AND "version" <= ${current.version}
        ORDER BY "version"`;
    return { version: current.version, state: buildReport(current.state, events) };
}

async function matchCentre(prisma) {
    // One indexed lookup per fixture, with no player lists or scoring history in the feed.
    return prisma.$queryRaw`
        SELECT m.id, m."startsAt", m."format"::text AS format, m.venue,
               CASE WHEN m.cancelled THEN 'CANCELLED' ELSE COALESCE(s.status::text, 'SCHEDULED') END AS status,
               s.version, s.state->>'result' AS result, s."createdAt" AS "updatedAt",
               COALESCE(s.state->'teams'->0->>'name', h.name) AS "homeName",
               COALESCE(s.state->'teams'->1->>'name', a.name) AS "awayName",
               COALESCE(s.state->'teams'->0->>'code', h.code) AS "homeCode",
               COALESCE(s.state->'teams'->1->>'code', a.code) AS "awayCode",
               m."homeTeamId", m."awayTeamId",
               COALESCE((SELECT jsonb_agg(jsonb_build_object(
                   'teamId', i->>'battingTeamId', 'runs', i->'runs', 'wickets', i->'wickets',
                   'balls', i->'balls', 'target', i->'target') ORDER BY ord)
                   FROM jsonb_array_elements(s.state->'innings') WITH ORDINALITY AS innings(i,ord)), '[]'::jsonb) AS innings
        FROM "Match" m
        JOIN "Team" h ON h.id = m."homeTeamId"
        JOIN "Team" a ON a.id = m."awayTeamId"
        LEFT JOIN LATERAL (
            SELECT state, status, version, "createdAt" FROM "ScoreEvent"
            WHERE "matchId" = m.id ORDER BY version DESC LIMIT 1
        ) s ON true
        ORDER BY m."startsAt", m.id`;
}

function addReportRoutes(router, prisma, room) {
    router.get("/match-centre", async (req, res) => {
        res.json({ matches: await matchCentre(prisma) });
    });
    router.get("/matches/:id/report", async (req, res) => {
        const matchId = id(req.params.id);
        res.json(await (room ? room.sharedReport(matchId) : matchReport(prisma, matchId)));
    });
}

module.exports = { addReportRoutes, matchCentre, buildReport, matchReport };
