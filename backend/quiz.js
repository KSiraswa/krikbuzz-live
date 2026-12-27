const { RequestError, requireValue } = require("./cricket-validation");
const { matchReport } = require("./match-reports");

// Scoring practice. The player applies a rule to a stated example.
// No future match outcome, entry cost, stake, payout or redeemable points.
const questions = [
    ["A wide goes for two more runs. How many runs are added?", [1, 2, 3], 3],
    ["A four is hit off a no-ball. How many runs are added?", [4, 5, 6], 5],
    ["A bowler finishes three overs. How many legal balls is that?", [12, 18, 24], 18],
    ["The first innings ends on 94. What is the target?", [93, 94, 95], 95],
    ["A batter makes 36 from 24 balls. What is the strike rate?", [120, 150, 180], 150],
    ["Two leg byes are taken. How many runs go to the batter?", [0, 1, 2], 0],
    ["After 4.5 overs, how many legal deliveries have been bowled?", [24, 27, 29], 29],
    ["A run out is recorded. How many wickets does the bowler earn?", [0, 1, 2], 0],
];

const overOptions = [
    { value: "0-5", label: "0–5 runs" },
    { value: "6-10", label: "6–10 runs" },
    { value: "11+", label: "11+ runs" },
];

function teamTotal(state, teamId) {
    return (state?.innings ?? []).reduce((sum, row) => sum + (row.battingTeamId === teamId ? row.runs : 0), 0);
}

function openTargets(ctx) {
    if (ctx.cancelled) return [];
    const { state, home, away, demo, cycle } = ctx;
    const targets = [];
    const canPickWinner = !state || (state.status === "LIVE" && state.innings.length === 1);
    if (canPickWinner) {
        targets.push({
            target: demo ? "WINNER:" + cycle : "MATCH_WINNER",
            title: "Match winner",
            prompt: "Who will win " + home.name + " vs " + away.name + "?",
            closes: "Locks at innings break",
            points: 2,
            options: [
                { value: "HOME", label: home.name },
                { value: "AWAY", label: away.name },
            ],
        });
    }
    let inningsNumber = null;
    let targetOver = null;
    if (!state) {
        inningsNumber = 1;
        targetOver = 1;
    } else if (state.status === "BREAK") {
        inningsNumber = state.innings.length + 1;
        targetOver = 1;
    } else if (state.status === "LIVE") {
        const row = state.innings.at(-1);
        const overIndex = Math.floor(row.balls / 6);
        const started = row.recent.some(b => b.over === overIndex);
        const nextOver = started ? overIndex + 2 : overIndex + 1;
        if (!state.overLimit || nextOver <= state.overLimit) {
            inningsNumber = row.number;
            targetOver = nextOver;
        }
    }
    if (inningsNumber && targetOver) {
        targets.push({
            target: demo ? "OVER:" + cycle + ":" + inningsNumber + ":" + targetOver : "OVER:" + inningsNumber + ":" + targetOver,
            title: "Over " + targetOver + " runs (Innings " + inningsNumber + ")",
            prompt: "How many runs will be scored in Over " + targetOver + "?",
            closes: "Locks before Over " + targetOver + " begins",
            points: 1,
            options: overOptions,
        });
    }
    return targets;
}

function winnerFromState(state, homeId, awayId) {
    if (!state || state.status !== "FINISHED") return null;
    if (["Match tied", "Match drawn", "No result"].includes(state.result)) return "NONE";
    const homeRuns = teamTotal(state, homeId);
    const awayRuns = teamTotal(state, awayId);
    if (homeRuns === awayRuns) return "NONE";
    return homeRuns > awayRuns ? "HOME" : "AWAY";
}

function overBracket(report, innNum, overNum) {
    const inn = report?.innings?.find(i => i.number === innNum);
    if (!inn) {
        return report?.status === "FINISHED" ? "VOID" : null;
    }
    if (inn.balls < overNum * 6 && !inn.end && report.status !== "FINISHED") return null;
    if (inn.balls < overNum * 6) return "VOID";
    const deliveries = inn.deliveries.filter(d => d.over === overNum);
    if (!deliveries.length) return "VOID";
    const runs = deliveries.reduce((sum, d) => sum + d.total, 0);
    if (runs <= 5) return "0-5";
    if (runs <= 10) return "6-10";
    return "11+";
}

async function evaluateTarget(ctx, target, loadManualReport) {
    if (ctx.demo) {
        const winMatch = /^WINNER:(\d+)$/.exec(target);
        if (winMatch) {
            const c = Number(winMatch[1]);
            if (ctx.cycle > c || (ctx.cycle === c && ctx.state.status === "FINISHED")) {
                return { settled: true, winner: winnerFromState(ctx.finalState, ctx.home.id, ctx.away.id), points: 2 };
            }
            return { settled: false };
        }
        const overMatch = /^OVER:(\d+):(\d+):(\d+)$/.exec(target);
        if (overMatch) {
            const [, c, innNum, overNum] = overMatch.map(Number);
            if (c > ctx.cycle) return { settled: false };
            const report = c < ctx.cycle ? ctx.finalReport : ctx.currentReport;
            const winner = overBracket(report, innNum, overNum);
            return winner ? { settled: true, winner, points: 1 } : { settled: false };
        }
        return { settled: false };
    }

    if (target === "MATCH_WINNER") {
        const winner = winnerFromState(ctx.state, ctx.home.id, ctx.away.id);
        return winner ? { settled: true, winner, points: 2 } : { settled: false };
    }
    const overMatch = /^OVER:(\d+):(\d+)$/.exec(target);
    if (overMatch) {
        const [, innNum, overNum] = overMatch.map(Number);
        const inn = ctx.state?.innings?.find(i => i.number === innNum);
        if (!inn) {
            return ctx.state?.status === "FINISHED" ? { settled: true, winner: "VOID", points: 1 } : { settled: false };
        }
        if (inn.balls < overNum * 6 && !inn.end && ctx.state.status !== "FINISHED") {
            return { settled: false };
        }
        const report = await loadManualReport();
        const winner = overBracket(report, innNum, overNum);
        return winner ? { settled: true, winner, points: 1 } : { settled: false };
    }
    return { settled: false };
}

async function matchContext(prisma, room, matchId) {
    if (matchId === "demo") {
        const info = await room.demo.cycleData();
        return {
            demo: true,
            cancelled: false,
            seq: info.seq,
            cycle: info.cycle,
            state: info.currentState,
            currentReport: info.currentReport,
            finalState: info.finalState,
            finalReport: info.finalReport,
            home: info.home,
            away: info.away,
        };
    }
    const match = await prisma.match.findUniqueOrThrow({
        where: { id: matchId },
        select: {
            id: true, cancelled: true,
            homeTeam: { select: { id: true, name: true, code: true } },
            awayTeam: { select: { id: true, name: true, code: true } },
        },
    });
    const score = await prisma.scoreEvent.findFirst({
        where: { matchId }, orderBy: { version: "desc" }, select: { version: true, state: true },
    });
    return {
        demo: false,
        cancelled: match.cancelled,
        seq: score?.version ?? 0,
        state: score?.state ?? null,
        home: match.homeTeam,
        away: match.awayTeam,
    };
}

const activeSettlements = new WeakMap();

async function runSettlement(prisma, room, matchId, existingCtx = null) {
    const ctx = existingCtx || await matchContext(prisma, room, matchId);
    const rows = await prisma.prediction.findMany({
        where: ctx.demo ? { matchId, settledAt: null } : { matchId },
        select: { id: true, target: true, pick: true, settledAt: true },
    });
    if (!rows.length) return;
    let cachedReport;
    const loadManualReport = async () => {
        if (!cachedReport) cachedReport = (await matchReport(prisma, matchId)).state;
        return cachedReport;
    };
    const outcomes = new Map();
    for (const target of new Set(rows.map(r => r.target))) {
        outcomes.set(target, await evaluateTarget(ctx, target, loadManualReport));
    }
    const now = new Date();
    const settleGroups = new Map();
    const resetIds = [];
    for (const row of rows) {
        const outcome = outcomes.get(row.target);
        if (outcome?.settled && !row.settledAt) {
            const correct = row.pick === outcome.winner;
            const points = correct ? outcome.points : 0;
            const key = `${correct}:${points}`;
            if (!settleGroups.has(key)) settleGroups.set(key, { correct, points, ids: [] });
            settleGroups.get(key).ids.push(row.id);
        } else if (!outcome?.settled && row.settledAt) {
            resetIds.push(row.id);
        }
    }
    if (!settleGroups.size && !resetIds.length) return;
    const ops = [];
    for (const group of settleGroups.values()) {
        ops.push(prisma.prediction.updateMany({
            where: { id: { in: group.ids }, settledAt: null },
            data: { correct: group.correct, points: group.points, settledAt: now },
        }));
    }
    if (resetIds.length) {
        // Reset if an Admin UNDO reverted the deciding delivery or result.
        ops.push(prisma.prediction.updateMany({
            where: { id: { in: resetIds }, settledAt: { not: null } },
            data: { correct: null, points: null, settledAt: null },
        }));
    }
    await prisma.$transaction(ops);
}

async function settlePredictions(prisma, room, matchId, existingCtx = null) {
    let byMatch = activeSettlements.get(prisma);
    if (!byMatch) {
        byMatch = new Map();
        activeSettlements.set(prisma, byMatch);
    }
    if (byMatch.has(matchId)) {
        if (existingCtx) return byMatch.get(matchId);
        await byMatch.get(matchId).catch(() => {});
    }
    const pending = runSettlement(prisma, room, matchId, existingCtx).finally(() => {
        if (byMatch.get(matchId) === pending) byMatch.delete(matchId);
    });
    byMatch.set(matchId, pending);
    return pending;
}

function addQuiz(router, prisma, room) {
    const base = "/matches/:id";
    async function question(matchId, seq) {
        const version = seq ?? (matchId === "demo" ? (await room.demo.score()).version :
            (await prisma.scoreEvent.findFirst({ where: { matchId }, orderBy: { version: "desc" },
                select: { version: true } }))?.version ?? 0);
        const round = Math.floor(version / 15);
        const [prompt, options, correct] = questions[round % questions.length];
        return { round, prompt, options, correct };
    }
    router.get(base + "/leaderboard", async (req, res) => {
        const matchId = await room.check(req.params.id);
        const ctx = await matchContext(prisma, room, matchId);
        await settlePredictions(prisma, room, matchId, ctx);
        const { round, prompt, options } = await question(matchId, ctx.seq);
        const leaders = await prisma.$queryRaw`
            SELECT u.name, (COALESCE(q.pts, 0) + COALESCE(p.pts, 0))::int AS points
            FROM "User" u
            LEFT JOIN (
                SELECT "userId", COUNT(*)::int AS pts
                FROM "QuizEntry" WHERE "matchId" = ${matchId} AND correct
                GROUP BY "userId"
            ) q ON q."userId" = u.id
            LEFT JOIN (
                SELECT "userId", COALESCE(SUM(points), 0)::int AS pts
                FROM "Prediction" WHERE "matchId" = ${matchId} AND points IS NOT NULL
                GROUP BY "userId"
            ) p ON p."userId" = u.id
            WHERE u.role = 'USER' AND (COALESCE(q.pts, 0) + COALESCE(p.pts, 0)) > 0
            ORDER BY points DESC, u.name, u.id LIMIT 20`;
        const entry = await prisma.quizEntry.findUnique({
            where: { matchId_userId_round: { matchId, userId: req.user.id, round } },
            select: { answer: true, correct: true },
        });
        const open = openTargets(ctx);
        const entries = await prisma.prediction.findMany({
            where: { matchId, userId: req.user.id },
            orderBy: { id: "desc" },
            take: 10,
            select: { target: true, pick: true, points: true, correct: true, settledAt: true },
        });
        const byTarget = new Map(entries.map(item => [item.target, item]));
        const challenge = {
            canEnter: req.user.role === "FAN",
            open: open.map(item => ({ ...item, entry: byTarget.get(item.target) ?? null })),
            entries,
        };
        res.json({ leaderboard: leaders, quiz: { round, prompt, options, entry, canEnter: req.user.role === "FAN" }, challenge });
    });
    router.post(base + "/predictions", async (req, res) => {
        if (req.user.role !== "FAN") throw new RequestError(403, "Only fans can enter the scoring quiz and predictions.");
        const matchId = await room.check(req.params.id);
        const body = req.body ?? {};
        if (Object.hasOwn(body, "target") || Object.hasOwn(body, "pick")) {
            const { target, pick } = body;
            requireValue(typeof target === "string" && typeof pick === "string" &&
                Object.keys(body).length === 2, "Submit a valid prediction target and pick.");
            const ctx = await matchContext(prisma, room, matchId);
            const available = openTargets(ctx).find(item => item.target === target);
            if (!available) throw new RequestError(409, "Predictions for this outcome have closed.");
            requireValue(available.options.some(opt => opt.value === pick), "Choose a listed prediction option.");
            try {
                const prediction = await prisma.prediction.create({
                    data: { userId: req.user.id, matchId, target, pick },
                    select: { target: true, pick: true, points: true, correct: true, settledAt: true },
                });
                return res.status(201).json({ prediction });
            } catch (error) {
                if (error.code === "P2002") throw new RequestError(409, "Already predicted this outcome.");
                throw error;
            }
        }
        const { round, options, correct } = await question(matchId);
        const { answer, round: submitted } = body;
        requireValue(Number.isInteger(submitted) && Number.isInteger(answer) &&
            Object.keys(body).length === 2, "Submit a round and a numeric answer.");
        if (submitted !== round) throw new RequestError(409, "This question has closed. Refresh the quiz.");
        requireValue(options.includes(answer), "Choose a listed score.");
        try {
            const entry = await prisma.quizEntry.create({
                data: { userId: req.user.id, matchId, round, answer, correct: answer === correct },
                select: { round: true, correct: true, answer: true },
            });
            res.status(201).json({ entry });
        } catch (error) {
            if (error.code === "P2002") throw new RequestError(409, "Already answered this round.");
            throw error;
        }
    });
}
module.exports = { addQuiz, settlePredictions };
