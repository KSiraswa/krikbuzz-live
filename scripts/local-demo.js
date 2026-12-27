// Loopback only. No .env, production database or pre-authorized accounts.
const path = require("node:path");
const { createInterface } = require("node:readline/promises");
const { startFixture } = require("../backend/test/fixture");
const { seedDemoFixture } = require("../backend/scripts/seed-demo");
const { promptForAdmin, formatSetupError } = require("../backend/scripts/first-admin");

async function main() {
    const app = await startFixture(0, { dist: path.resolve(__dirname, "../frontend/dist") });
    const { matchId } = await seedDemoFixture(app.prisma);
    console.log("Temporary local demo. All changes disappear on exit.");
    console.log("Create a throwaway account at", app.url + "/signup");
    console.log("Looping demo", app.url + "/matches/demo/live");
    console.log("Manual scoring", app.url + "/matches/" + matchId + "/live");
    if (process.stdin.isTTY) {
        const terminal = createInterface({ input: process.stdin, output: process.stdout });
        terminal.on("SIGINT", () => process.exit(0));
        console.log("After signup, optionally grant the first local Admin. Press Enter to skip.");
        try {
            await promptForAdmin(terminal, app.prisma);
        } catch (error) {
            console.error(formatSetupError(error));
        } finally {
            terminal.close();
        }
    }
    console.log("Press Ctrl+C to stop.");
}

main().catch(() => {
    console.error("Could not start the isolated demo. Run npm run build after installing dependencies.");
    process.exit(1);
});
