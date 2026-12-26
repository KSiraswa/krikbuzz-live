const { createInterface } = require("node:readline/promises");

class SetupError extends Error {}

// Run only from a trusted backend terminal. There is no HTTP route for promotion.
async function setFirstAdmin(prisma, email) {
    return prisma.$transaction(async tx => {
        if (await tx.user.findFirst({ where: { role: "ADMIN" }, select: { id: true } })) {
            throw new SetupError("An Admin already exists. No role was changed.");
        }
        const account = await tx.user.findUnique({
            where: { email: email.trim().toLowerCase() }, select: { id: true },
        });
        if (!account) throw new SetupError("Register the account first. No role was changed.");
        await tx.user.update({
            where: { id: account.id }, data: { role: "ADMIN" }, select: { id: true },
        });
    }, { isolationLevel: "Serializable", timeout: 15000 });
}

async function main() {
    if (!process.stdin.isTTY) throw new SetupError("Run setup from an interactive terminal.");
    const prisma = require("../db");
    const terminal = createInterface({ input: process.stdin, output: process.stdout });
    try {
        const email = await terminal.question("Email of the account you registered and control: ");
        if (!email.trim()) return;
        const confirmation = await terminal.question("Grant this account full Admin access? Type GRANT to confirm: ");
        if (confirmation !== "GRANT") return;
        await setFirstAdmin(prisma, email);
        console.log("First Admin configured. Refresh your account page.");
    } finally {
        terminal.close();
        await prisma.$disconnect();
    }
}

if (require.main === module) {
    main().catch(error => {
        console.error(error instanceof SetupError ? error.message : "Setup failed. Check your database and retry.");
        process.exitCode = 1;
    });
}

module.exports = { setFirstAdmin };
