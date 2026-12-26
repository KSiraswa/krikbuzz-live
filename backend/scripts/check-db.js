async function checkDatabase() {
    const prisma = require("../db");
    try {
        const [result] = await prisma.$queryRaw`SELECT 1 AS ok`;
        if (result.ok !== 1) throw new Error("Unexpected query result");
        console.log("Database connection OK.");

        await prisma.user.findFirst({ select: { id: true } });
        console.log("User model query OK.");
    } finally {
        await prisma.$disconnect();
    }
}

checkDatabase().catch(() => {
    // Driver errors can contain connection details.
    console.error("Database check failed. Check DATABASE_URL, client generation, and migration status.");
    process.exitCode = 1;
});
