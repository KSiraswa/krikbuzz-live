const { Router } = require("express");
const { Role, PlayerRole, MatchFormat } = require("@prisma/client");
const isISO8601 = require("validator/lib/isISO8601");
const { allowRoles } = require("./auth");
const { RequestError, requireValue, id } = require("./cricket-validation");
const { addMatchSetupRoutes, invalidateSetup, matchInclude, presentMatch, attachSetup, teams, requireUnstarted } = require("./match-setup");
const { addScoreRoutes } = require("./score-routes");
const { addReportRoutes } = require("./match-reports");
const { addRoomRoutes } = require("./room");

function text(value, label, max = 80) {
    requireValue(typeof value === "string" && value.isWellFormed() && !/\p{Cc}/u.test(value),
        "Enter a valid " + label + ".");
    const clean = value.trim().replace(/\s+/gu, " ");
    requireValue(clean && clean.length <= max, "Enter a " + label + " of 1 to " + max + " characters.");
    return clean;
}

function choice(options, message) {
    return value => {
        requireValue(Object.values(options).includes(value), message);
        return value;
    };
}

function flag(value) {
    requireValue(typeof value === "boolean", "Status must be true or false.");
    return value;
}

const fields = {
    team: {
        name: value => text(value, "team name"),
        city: value => text(value, "city"),
        code(value) {
            const code = text(value, "team code", 6);
            requireValue(/^[a-z0-9]{2,6}$/i.test(code), "Use 2–6 letters or numbers for the team code.");
            return code.toUpperCase();
        },
        archived: flag,
    },
    player: {
        name: value => text(value, "player name"),
        teamId: id,
        role: choice(PlayerRole, "Choose a valid player role."),
        jerseyNumber(value) {
            requireValue(value === null || (Number.isInteger(value) && value >= 0 && value <= 999),
                "Jersey number must be between 0 and 999.");
            return value;
        },
        archived: flag,
    },
    match: {
        homeTeamId: id,
        awayTeamId: id,
        format: choice(MatchFormat, "Choose a valid match format."),
        venue: value => text(value, "venue", 120),
        startsAt(value) {
            requireValue(typeof value === "string" && isISO8601(value, { strict: true }) &&
                /T\d\d:\d\d.*(Z|[+-]\d\d:\d\d)$/.test(value) && Number.isFinite(Date.parse(value)),
                "Enter a valid match date and time with a time zone.");
            return new Date(value);
        },
        cancelled: flag,
    },
};

function parse(model, body, creating) {
    requireValue(body && typeof body === "object" && !Array.isArray(body) && Object.keys(body).length,
        "Provide the fields to save.");
    const data = {};
    for (const key of Object.keys(body)) {
        requireValue(Object.hasOwn(fields[model], key), "Unknown field.");
        data[key] = fields[model][key](body[key]);
    }
    if (creating) {
        for (const key of Object.keys(fields[model])) {
            if (!["archived", "cancelled", "jerseyNumber"].includes(key)) {
                requireValue(Object.hasOwn(data, key), "Missing field " + key + ".");
            }
        }
        requireValue(!data.archived && !data.cancelled, "New entries must be active.");
    }
    return data;
}

const involving = ids => ({
    OR: [{ homeTeamId: { in: ids } }, { awayTeamId: { in: ids } }],
});

async function checkRelations(tx, model, record) {
    if (model === "team") {
        if (!record.archived) return;
        const player = await tx.player.findFirst({ where: { teamId: record.id, archived: false } });
        const match = await tx.match.findFirst({ where: {
            ...involving([record.id]), cancelled: false, startsAt: { gte: new Date() },
        } });
        if (player || match) {
            throw new RequestError(409, "Move or archive active players and cancel upcoming fixtures first.");
        }
        return;
    }

    const teams = model === "player" ? [record.teamId] : [record.homeTeamId, record.awayTeamId];
    requireValue(new Set(teams).size === teams.length, "Choose two different teams.");
    if (record.archived || record.cancelled) return;

    const count = await tx.team.count({ where: { id: { in: teams }, archived: false } });
    if (count !== teams.length) throw new RequestError(409, "Choose active teams.");
    if (model === "match") {
        const clash = await tx.match.findFirst({ where: {
            ...involving(teams), startsAt: record.startsAt, cancelled: false,
            ...(record.id && { id: { not: record.id } }),
        } });
        if (clash) throw new RequestError(409, "A team already has a fixture at this start time.");
    }
}

const relations = {
    team: { _count: { select: { players: { where: { archived: false } } } } },
    player: { team: true },
    match: matchInclude,
};

function createCricket(prisma, room) {
    const router = Router();
    const admin = allowRoles(Role.ADMIN);
    router.use(allowRoles(Role.FAN, Role.ADMIN));
    addRoomRoutes(router, prisma, room, admin);
    addMatchSetupRoutes(router, prisma, admin);
    addScoreRoutes(router, prisma, admin);
    addReportRoutes(router, prisma, room);

    for (const [plural, model] of Object.entries({ teams: "team", players: "player", matches: "match" })) {
        const path = "/" + plural;
        const include = relations[model];
        const present = model === "match" ? presentMatch : record => record;
        router.get([path, path + "/:id"], async (req, res) => {
            const where = {};
            const archived = req.user.role === Role.ADMIN && req.query.includeArchived === "true";
            if (model !== "match" && !archived) where.archived = false;
            if (req.params.id) {
                where.id = id(req.params.id);
                const record = await prisma[model].findFirst({
                    where, include: model === "team" ? {
                        ...include, players: { where: { archived: false }, orderBy: { name: "asc" } },
                    } : include,
                });
                if (!record) throw new RequestError(404, "Record not found.");
                return res.json({ [model]: present(record) });
            }
            if (req.query.teamId !== undefined) {
                const teamId = id(req.query.teamId);
                if (model === "match") Object.assign(where, involving([teamId]));
                if (model === "player") where.teamId = teamId;
            }
            const orderBy = model === "match" ? { startsAt: "asc" } : { name: "asc" };
            const records = await prisma[model].findMany({ where, include, orderBy });
            const results = records.map(present);
            if (model === "match" && !where.OR) results.push(await room.demo.match());
            res.json({ [plural]: results });
        });

        async function save(req, res) {
            const key = req.params.id && id(req.params.id);
            const data = parse(model, req.body, !key);
            // Check both sides of each fixture and roster changes in the same transaction.
            const saved = await prisma.$transaction(async tx => {
                const where = { id: key };
                const current = key ? await tx[model].findUniqueOrThrow({ where }) : {};
                if (key && model === "match") await requireUnstarted(tx, key);
                await checkRelations(tx, model, { ...current, ...data });
                if (key && model === "match") await invalidateSetup(tx, current, data);
                const args = { data, include: model === "match" ? teams : include };
                const result = key ? await tx[model].update({ where, ...args }) : await tx[model].create(args);
                return model === "match" ? attachSetup(tx, result) : result;
            }, { isolationLevel: "Serializable", timeout: 15000 });
            res.status(key ? 200 : 201).json({ [model]: present(saved) });
        }

        router.post(path, admin, save);
        router.patch(path + "/:id", admin, save);
    }

    router.use((error, req, res, next) => {
        if (error instanceof RequestError) return res.status(error.status).json({ error: error.message });
        if (error.code === "P2025") return res.status(404).json({ error: "Record not found." });
        if (error.code === "P2002") {
            if (req.path.startsWith("/matches")) {
                return res.status(409).json({ error: "Match setup changed. Reload before saving." });
            }
            const message = req.path.startsWith("/players")
                ? "This jersey number is in use on that team." : "This team name or code is in use.";
            return res.status(409).json({ error: message });
        }
        if (error.code === "P2003" || error.code === "P2034") {
            return res.status(409).json({ error: "The selected records changed. Refresh and try again." });
        }
        next(error);
    });

    return router;
}

module.exports = { createCricket };
