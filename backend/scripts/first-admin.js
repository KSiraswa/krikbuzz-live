const { createInterface } = require("node:readline/promises");

class SetupError extends Error {}

function formatSetupError(error) {
    if (error instanceof SetupError) return error.message;
    const code = typeof error?.code === "string" && /^P\d{4}$/.test(error.code) ? error.code : null;
    if (code === "P2028") {
        if (/start a transaction|starting (?:a |the )?transaction/i.test(error.message)) {
            return "Setup failed (P2028). The transaction could not start in time. Run db:check and retry.";
        }
        return "Setup failed (P2028). The transaction expired or closed. Check database latency and retry.";
    }
    if (code === "P1010" || error?.code === "42501") return "Setup failed. Check SELECT and role UPDATE privileges on User.";
    if (code === "P2021" || code === "P2022") return "Setup failed. Check schema migrations with db:status.";
    if (code === "P2034") {
        return "Setup failed (P2034): Database write conflict while updating role. Retry setup.";
    }
    if (code === "P1001" || code === "P1008" || code === "P1017") {
        return `Setup failed (${code}): Could not reach the database server reliably. Check your Neon status and retry.`;
    }
    return code
        ? `Setup failed (${code}). Check your database connection, permissions, and migrations and retry.`
        : "Setup failed. Check your database connection and retry.";
}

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
    }, { isolationLevel: "Serializable", maxWait: 15000, timeout: 15000 });
}

async function promptForAdmin(terminal, prisma) {
    const email = await terminal.question("Email of the account you registered and control: ");
    if (!email.trim()) return;
    const confirmation = await terminal.question("Grant this account full Admin access? Type GRANT to confirm: ");
    if (confirmation !== "GRANT") {
        console.log("Confirmation did not match GRANT. No role was changed.");
        return;
    }
    await setFirstAdmin(prisma, email);
    console.log("First Admin configured. Refresh your account page.");
}

async function main() {
    if (!process.stdin.isTTY) throw new SetupError("Run setup from an interactive terminal.");
    const prisma = require("../db");
    const terminal = createInterface({ input: process.stdin, output: process.stdout });
    try {
        await promptForAdmin(terminal, prisma);
    } finally {
        terminal.close();
        await prisma.$disconnect();
    }
}

if (require.main === module) {
    main().catch(error => {
        console.error(formatSetupError(error));
        process.exitCode = 1;
    });
}

module.exports = { SetupError, formatSetupError, setFirstAdmin, promptForAdmin };
