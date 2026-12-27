const fs = require("node:fs");
const path = require("node:path");
const { once } = require("node:events");
const { randomBytes } = require("node:crypto");
const { PGlite } = require("@electric-sql/pglite");
const { PGLiteSocketServer } = require("@electric-sql/pglite-socket");
const { PrismaPg } = require("@prisma/adapter-pg");
const { PrismaClient } = require("@prisma/client");
const { createServer } = require("../app");

// Run the real migrations and Prisma queries in memory, without loading .env.
async function startFixture(port = 0, options = {}) {
    const db = new PGlite();
    const migrations = path.join(__dirname, "../prisma/migrations");
    for (const folder of fs.readdirSync(migrations).filter(name => /^\d/.test(name)).sort()) {
        await db.exec(fs.readFileSync(path.join(migrations, folder, "migration.sql"), "utf8"));
    }
    const socket = new PGLiteSocketServer({ db, host: "127.0.0.1", port: 0 });
    await socket.start();
    const adapter = new PrismaPg({
        connectionString: "postgresql://postgres@" + socket.getServerConn() + "/postgres",
        max: 1,
    });
    const prisma = new PrismaClient({ adapter });
    const secret = randomBytes(64).toString("base64url");
    const server = createServer({ ...options, prisma, secret }).listen(port, "127.0.0.1");
    await once(server, "listening");
    return {
        url: "http://127.0.0.1:" + server.address().port,
        prisma,
        secret,
        async close() {
            server.closeLive();
            await new Promise(resolve => server.close(resolve));
            await prisma.$disconnect();
            await socket.stop();
            await db.close();
        },
    };
}

module.exports = { startFixture };
