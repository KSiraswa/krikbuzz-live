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

// A new pooled Neon connection can take longer than Prisma's default 2s.
// Allow connection acquisition without extending running transaction lifetimes.
module.exports = new PrismaClient({ adapter, transactionOptions: { maxWait: 15000 } });
