class SeedConflict extends Error {}

const DEMO_START = new Date("2026-12-27T14:00:00Z");
const DEMO_VENUE = "National Cricket Ground";
const DEMO_FORMAT = "T10";

const TEAMS = [
    {
        code: "EMR",
        name: "Emerald Strikers",
        city: "Bengaluru",
        players: [
            ["Aarav Sharma", "BATTER", 7],
            ["Rohan Kulkarni", "WICKET_KEEPER", 18],
            ["Vikram Iyer", "BATTER", 45],
            ["Kabir Malhotra", "ALL_ROUNDER", 12],
            ["Devansh Nair", "BATTER", 23],
            ["Siddharth Verma", "ALL_ROUNDER", 33],
            ["Pranav Joshi", "BOWLER", 9],
            ["Nikhil Menon", "BOWLER", 14],
            ["Harshvardhan Rao", "BOWLER", 21],
            ["Yashwant Patil", "BOWLER", 27],
            ["Tarun Deshmukh", "BOWLER", 99],
        ],
    },
    {
        code: "CRM",
        name: "Crimson Royals",
        city: "Jaipur",
        players: [
            ["Kunal Chauhan", "BATTER", 10],
            ["Aditya Rathore", "WICKET_KEEPER", 1],
            ["Manav Saxena", "BATTER", 19],
            ["Rehan Siddiqui", "ALL_ROUNDER", 24],
            ["Ishaan Tiwari", "BATTER", 5],
            ["Varun Bhatia", "ALL_ROUNDER", 17],
            ["Deepak Hooda", "BOWLER", 11],
            ["Gaurav Bansal", "BOWLER", 8],
            ["Saurabh Yadav", "BOWLER", 4],
            ["Chetan Bisht", "BOWLER", 15],
            ["Ankit Solanki", "BOWLER", 29],
        ],
    },
];

async function ensureTeam(tx, spec) {
    const candidates = await tx.team.findMany({ where: { OR: [
        { code: spec.code }, { name: { equals: spec.name, mode: "insensitive" } },
    ] } });
    let [team] = candidates;
    if (team && (candidates.length > 1 || team.archived || team.name !== spec.name || team.code !== spec.code)) {
        throw new SeedConflict("Demo team name or code conflicts with existing data.");
    }
    let teamCreated = false;
    if (!team) {
        team = await tx.team.create({
            data: { code: spec.code, name: spec.name, city: spec.city },
        });
        teamCreated = true;
    }

    const existing = await tx.player.findMany({
        where: { teamId: team.id },
        orderBy: [{ name: "asc" }],
    });
    const usedJerseys = new Set(existing.map(p => p.jerseyNumber).filter(n => n !== null));
    const missing = [];

    for (const [name, role, jersey] of spec.players) {
        const matches = existing.filter(p => p.name.trim().toLowerCase() === name.toLowerCase());
        const [player] = matches;
        if (player && (matches.length > 1 || player.archived || player.role !== role)) {
            throw new SeedConflict("Demo player conflicts with an existing roster.");
        }
        if (!player) {
            const assignedJersey = usedJerseys.has(jersey) ? null : jersey;
            if (assignedJersey !== null) usedJerseys.add(assignedJersey);
            missing.push({ teamId: team.id, name, role, jerseyNumber: assignedJersey });
        }
    }
    // Keep network round trips bounded on Neon. INSERT RETURNING order is unspecified.
    if (missing.length) existing.push(...await tx.player.createManyAndReturn({ data: missing }));
    const xi = spec.players.map(([name]) => existing.find(p => p.name.trim().toLowerCase() === name.toLowerCase()));
    return { team, xi, teamCreated, playersCreated: missing.length };
}

async function seedDemoFixture(prisma) {
    return prisma.$transaction(async tx => {
        const home = await ensureTeam(tx, TEAMS[0]);
        const away = await ensureTeam(tx, TEAMS[1]);

        const matches = await tx.match.findMany({
            where: {
                homeTeamId: home.team.id,
                awayTeamId: away.team.id,
                startsAt: DEMO_START,
            },
        });
        let [match] = matches;
        if (match && (matches.length > 1 || match.cancelled || match.format !== DEMO_FORMAT || match.venue !== DEMO_VENUE)) {
            throw new SeedConflict("Demo fixture conflicts with an existing match.");
        }
        let matchCreated = false;
        if (!match) {
            match = await tx.match.create({
                data: {
                    homeTeamId: home.team.id,
                    awayTeamId: away.team.id,
                    format: DEMO_FORMAT,
                    venue: DEMO_VENUE,
                    startsAt: DEMO_START,
                },
            });
            matchCreated = true;
        }

        const existingSetup = await tx.matchSetup.findFirst({
            where: { matchId: match.id },
            orderBy: { version: "desc" },
            include: { members: true, innings: true },
        });
        if (existingSetup) {
            const opening = existingSetup.innings.find(i => i.number === 1);
            const validXI = [home, away].every(({ team, xi }) => xi.every(p =>
                existingSetup.members.some(m => m.teamId === team.id && m.playerId === p.id)));
            if (!validXI || existingSetup.members.length !== 22 || existingSetup.tossWinnerId !== home.team.id ||
                existingSetup.decision !== "BAT" || opening?.overLimit !== 10 || opening.battingTeamId !== home.team.id ||
                opening.bowlingTeamId !== away.team.id || opening.strikerId !== home.xi[0].id ||
                opening.nonStrikerId !== home.xi[1].id || opening.bowlerId !== away.xi[6].id) {
                throw new SeedConflict("Existing match setup differs from the demo. No changes made.");
            }
        }
        let setupCreated = false;
        if (!existingSetup) {
            await tx.matchSetup.create({
                data: {
                    matchId: match.id,
                    version: 1,
                    tossWinnerId: home.team.id,
                    decision: "BAT",
                    members: {
                        createMany: {
                            data: [
                                ...home.xi.map(p => ({ playerId: p.id, teamId: home.team.id })),
                                ...away.xi.map(p => ({ playerId: p.id, teamId: away.team.id })),
                            ],
                        },
                    },
                    innings: {
                        create: {
                            number: 1,
                            battingTeamId: home.team.id,
                            bowlingTeamId: away.team.id,
                            overLimit: 10,
                            strikerId: home.xi[0].id,
                            nonStrikerId: home.xi[1].id,
                            bowlerId: away.xi[6].id,
                        },
                    },
                },
            });
            setupCreated = true;
        }

        return {
            matchId: match.id,
            teamsCreated: Number(home.teamCreated) + Number(away.teamCreated),
            playersCreated: home.playersCreated + away.playersCreated,
            matchCreated,
            setupCreated,
        };
    }, { isolationLevel: "Serializable", maxWait: 15000, timeout: 20000 });
}

if (require.main === module) {
    const prisma = require("../db");
    seedDemoFixture(prisma)
        .then(summary => {
            console.log("Demo seed summary:", JSON.stringify(summary));
        })
        .catch(error => {
            console.error("Demo seed failed.", error instanceof SeedConflict ? error.message : "Check db:check and db:status.");
            process.exitCode = 1;
        })
        .finally(() => prisma.$disconnect());
}

module.exports = { seedDemoFixture, TEAMS, DEMO_START };
