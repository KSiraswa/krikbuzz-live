const { defineConfig } = require("prisma/config");
const path = require("node:path");

require("dotenv").config({ path: path.join(__dirname, ".env"), quiet: true });

// Prisma Migrate uses a direct Neon connection, bypassing the pooler.
function migrationUrl(connectionString) {
    if (!URL.canParse(connectionString)) {
        throw new Error("DATABASE_URL must be a PostgreSQL connection string.");
    }
    const url = new URL(connectionString);
    if (url.hostname.endsWith(".neon.tech")) {
        url.hostname = url.hostname.replace("-pooler.", ".");
    }
    return url.href;
}

module.exports = defineConfig({
    schema: "prisma/schema.prisma",
    migrations: { path: "prisma/migrations" },
    datasource: process.env.DATABASE_URL
        ? { url: migrationUrl(process.env.DATABASE_URL) }
        : undefined,
});
