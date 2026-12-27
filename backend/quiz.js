const { RequestError, requireValue } = require("./cricket-validation");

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

function addQuiz(router, prisma, room) {
    const base = "/matches/:id";
    async function question(matchId) {
        const seq = matchId === "demo" ? (await room.demo.score()).version :
            (await prisma.scoreEvent.findFirst({ where: { matchId }, orderBy: { version: "desc" },
                select: { version: true } }))?.version ?? 0;
        const round = Math.floor(seq / 15);
        const [prompt, options, correct] = questions[round % questions.length];
        return { round, prompt, options, correct };
    }
    router.get(base + "/leaderboard", async (req, res) => {
        const matchId = await room.check(req.params.id);
        const { round, prompt, options } = await question(matchId);
        const leaders = await prisma.$queryRaw`
            SELECT u.name, COUNT(*)::int AS points
            FROM "QuizEntry" q JOIN "User" u ON u.id = q."userId"
            WHERE q."matchId" = ${matchId} AND q.correct
            GROUP BY u.id, u.name ORDER BY points DESC, u.name, u.id LIMIT 20`;
        const entry = await prisma.quizEntry.findUnique({
            where: { matchId_userId_round: { matchId, userId: req.user.id, round } },
            select: { answer: true, correct: true },
        });
        res.json({ leaderboard: leaders, quiz: { round, prompt, options, entry } });
    });
    router.post(base + "/predictions", async (req, res) => {
        const matchId = await room.check(req.params.id);
        const { round, options, correct } = await question(matchId);
        const { answer, round: submitted } = req.body ?? {};
        requireValue(Number.isInteger(submitted) && Number.isInteger(answer) &&
            Object.keys(req.body).length === 2, "Submit a round and a numeric answer.");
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
module.exports = { addQuiz };
