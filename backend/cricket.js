const { Router } = require("express");
const { Role, PlayerRole, MatchFormat } = require("@prisma/client");
const isUUID = require("validator/lib/isUUID");
const isISO8601 = require("validator/lib/isISO8601");
const { allowRoles } = require("./auth");

class RequestError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}

function requireValue(valid, message) {
    if (!valid) throw new RequestError(400, message);
}

function text(value, label, max = 80) {
    requireValue(typeof value === "string" && value.isWellFormed() && !/\p{Cc}/u.test(value),
        "Enter a valid " + label + ".");
    const clean = value.trim().replace(/\s+/gu, " ");
    requireValue(clean && clean.length <= max, "Enter a " + label + " of 1 to " + max + " characters.");
    return clean;
}

function id(value) {
    requireValue(typeof value === "string" && isUUID(value), "Invalid ID.");
    return value.toLowerCase();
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
    match: { homeTeam: true, awayTeam: true },
};

function createCricket(prisma) {
    const router = Router();
    const admin = allowRoles(Role.ADMIN);
    router.use(allowRoles(Role.FAN, Role.ADMIN));

    for (const [plural, model] of Object.entries({ teams: "team", players: "player", matches: "match" })) {
        const path = "/" + plural;
        const include = relations[model];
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
                return res.json({ [model]: record });
            }
            if (req.query.teamId !== undefined) {
                const teamId = id(req.query.teamId);
                if (model === "match") Object.assign(where, involving([teamId]));
                if (model === "player") where.teamId = teamId;
            }
            const orderBy = model === "match" ? { startsAt: "asc" } : { name: "asc" };
            const records = await prisma[model].findMany({ where, include, orderBy });
            res.json({ [plural]: records });
        });

        async function save(req, res) {
            const key = req.params.id && id(req.params.id);
            const data = parse(model, req.body, !key);
            // Check both sides of each fixture and roster changes in the same transaction.
            const saved = await prisma.$transaction(async tx => {
                const where = { id: key };
                const current = key ? await tx[model].findUniqueOrThrow({ where }) : {};
                await checkRelations(tx, model, { ...current, ...data });
                return key ? tx[model].update({ where, data, include })
                    : tx[model].create({ data, include });
            }, { isolationLevel: "Serializable", timeout: 15000 });
            res.status(key ? 200 : 201).json({ [model]: saved });
        }

        router.post(path, admin, save);
        router.patch(path + "/:id", admin, save);
    }

    router.use((error, req, res, next) => {
        if (error instanceof RequestError) return res.status(error.status).json({ error: error.message });
        if (error.code === "P2025") return res.status(404).json({ error: "Record not found." });
        if (error.code === "P2002") {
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
