const { RequestError, id, requireValue } = require("./cricket-validation");
const { matchReport } = require("./match-reports");
const { createDemo } = require("./demo");
const { abusive } = require("./language");
const { addQuiz } = require("./quiz");
const { subscription } = require("./alerts");
const { resolveWithFallback } = require("./gemini");

function cursor(value = "0") {
    requireValue(typeof value === "string" && /^\d{1,10}$/.test(value) && Number(value) <= 2147483647, "Invalid sequence.");
    return Number(value);
}

function createRoom(prisma, gemini = null) {
    const demo = createDemo(prisma);
    async function check(value) {
        if (value === "demo") return "demo";
        const matchId = id(value);
        await prisma.match.findUniqueOrThrow({ where: { id: matchId }, select: { id: true } });
        return matchId;
    }
    const fetchReport = key => key === "demo" ? demo.score(true) : matchReport(prisma, id(key));
    // Share a read across viewers of one revision. A commit invalidates even
    // an in-flight read so a later drain cannot return a stale version.
    const reads = new Map();
    function sharedReport(key) {
        if (key === "demo") return demo.score(true);
        const matchId = id(key);
        if (!reads.has(matchId)) {
            const pending = fetchReport(matchId).finally(() => {
                if (reads.get(matchId) === pending) reads.delete(matchId);
            });
            reads.set(matchId, pending);
        }
        return reads.get(matchId);
    }

    async function history(key, since, limit = 500) {
        if (key === "demo") {
            await demo.ready();
            const end = demo.version();
            const first = since === null ? end : since;
            const balls = [];
            for (let seq = first + 1; seq <= Math.min(first + limit, end); seq++) balls.push(demo.ball(seq));
            return { balls, latest: end, hasMore: first + limit < end };
        }
        const { version, state } = await sharedReport(key);
        const events = since === null || !state ? [] : state.innings.flatMap(row =>
            row.deliveries.filter(d => d.version > since).reverse().map(d => ({
                ...d, type: "ball", matchId: key, seq: d.version, innings: row.number, commentary: d.text,
            })));
        return { balls: events.slice(0, limit), latest: version, hasMore: events.length > limit };
    }
    return { demo, check, report: sharedReport, sharedReport, history, gemini, invalidate: matchId => reads.delete(matchId) };
}

function field(body, key, length) {
    const s = body?.[key];
    requireValue(typeof s === "string" && s.isWellFormed() && s.trim() &&
        s.length <= length && !/[\p{Cc}\p{Cf}]/u.test(s), "Provide a valid " + key + " (maximum " + length + " characters).");
    return s.trim();
}

const messageFields = { id: true, text: true, createdAt: true, user: { select: { name: true } } };

function addRoomRoutes(router, prisma, room, admin) {
    addQuiz(router, prisma, room);
    const base = "/matches/:id";
    router.get(base + "/alerts", async (req, res) => {
        const matchId = await room.check(req.params.id);
        res.json(req.app.locals.alerts.settings(req.sessionId, matchId));
    });
    router.post(base + "/alerts", async (req, res) => {
        const matchId = await room.check(req.params.id);
        const alerts = req.app.locals.alerts;
        const settings = alerts.settings(req.sessionId, matchId);
        if (req.body?.enabled === false) {
            if (settings.active) alerts.remove(req.sessionId);
        } else {
            if (!settings.publicKey) throw new RequestError(503, "Push alerts are not configured.");
            const value = subscription(req.body?.subscription);
            requireValue(value, "Unsupported push subscription.");
            const since = matchId === "demo" ? (await room.demo.score()).version : 0;
            alerts.register(req, matchId, value, since);
        }
        res.json(alerts.settings(req.sessionId, matchId));
    });
    router.get("/matches/demo", async (req, res) => res.json({ match: await room.demo.match() }));
    router.get("/matches/demo/score", async (req, res) => res.json(await room.demo.score()));
    router.get("/matches/demo/report", async (req, res) => res.json(await room.demo.score(true)));
    router.get(base + "/balls", async (req, res) => {
        const data = await room.history(req.params.id, cursor(req.query.since));
        res.json(data);
    });
    router.post(base + "/simulate", admin, async (req, res) => {
        requireValue(req.params.id === "demo", "Simulation is available on the demo fixture only.");
        const ball = await room.demo.advance();
        req.app.locals.live?.advance();
        res.json({ ball });
    });
    router.post(base + "/ask", async (req, res) => {
        const question = field(req.body, "question", 180);
        const { state, version } = await room.report(req.params.id);
        if (!state) return res.json({ answer: "No deliveries have been recorded.", version, status: "answered", source: "local" });
        const row = req.body.innings === undefined ? state.innings.at(-1)
            : state.innings.find(i => i.number === req.body.innings);
        requireValue(row, "Unknown innings.");
        const { analyse } = await import("../frontend/src/matchInsights.js");
        const local = analyse(state, row).explain(question);
        const fallbackText = "I couldn’t match that question. Try a suggestion or enter a player’s full name.";
        const { answer, status, source } = await resolveWithFallback(room.gemini, {
            question, state, row, localAnswer: local.text, localKind: local.kind, fallbackText,
        });
        res.json({ answer, innings: row.number, version, status, source });
    });
    router.get(base + "/chat", async (req, res) => {
        const matchId = await room.check(req.params.id);
        const messages = await prisma.chatMessage.findMany({ where: { matchId }, orderBy: { id: "desc" },
            take: 50, select: messageFields });
        res.json({ messages: messages.reverse() });
    });
    router.post(base + "/chat", async (req, res) => {
        const matchId = await room.check(req.params.id);
        const userId = req.user.id;
        const text = field(req.body, "text", 280);
        if (abusive(text)) throw new RequestError(422, "Please keep the conversation respectful.");
        const message = await prisma.$transaction(async tx => {
            // Serialize this user's rolling limit even across tabs and sessions.
            await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId}::uuid FOR UPDATE`;
            const recent = await tx.chatMessage.count({
                where: { userId, createdAt: { gt: new Date(Date.now() - 10000) } },
            });
            if (recent >= 5) throw new RequestError(429, "Five messages per ten seconds. Please wait.");
            return tx.chatMessage.create({ data: { matchId, userId, text }, select: messageFields });
        }, { timeout: 15000 });
        req.app.locals.live?.chat(matchId, message);
        res.status(201).json({ message });
    });
}

module.exports = { createRoom, addRoomRoutes, cursor };
