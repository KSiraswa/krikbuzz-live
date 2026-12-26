const path = require("node:path");
const { PrismaClient } = require("@prisma/client");
const { PrismaNeon } = require("@prisma/adapter-neon");

require("dotenv").config({ path: path.join(__dirname, ".env"), quiet: true });

if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is required for database access.");
}

const adapter = new PrismaNeon({
    connectionString: process.env.DATABASE_URL,
    connectionTimeoutMillis: 15000,
});

module.exports = new PrismaClient({ adapter });
