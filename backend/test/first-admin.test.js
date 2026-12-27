const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { startFixture } = require("./fixture");
const { SetupError, formatSetupError, setFirstAdmin, promptForAdmin } = require("../scripts/first-admin");

let app;
before(async () => { app = await startFixture(); });
after(async () => { await app?.close(); });

test("blank account or non-exact GRANT never opens a transaction", async () => {
    for (const answers of [["  "], ["owner@example.org", "grant"], ["owner@example.org", "GRANT "]]) {
        await promptForAdmin({ question: async () => answers.shift() }, {
            $transaction: () => assert.fail("Unconfirmed role change"),
        });
        assert.equal(answers.length, 0);
    }
});

test("start timeout, expired transaction and access errors have distinct safe diagnostics", () => {
    const safe = (code, message) => formatSetupError({ code, message: message + " PRIVATE" });
    assert.match(safe("P2028", "Unable to start a transaction in the given time"), /start in time/);
    assert.match(safe("P2028", "expired"), /expired/);
    assert.match(safe("42501", "denied"), /UPDATE/);
    assert.match(safe("P2022", "missing"), /db:status/);
    assert.doesNotMatch(safe("PRIVATE", "connection"), /PRIVATE/);
});

test("setFirstAdmin sets explicit transaction maxWait for cold pooled connections", async () => {
    let seenOptions = null;
    const mockPrisma = {
        async $transaction(fn, options) {
            seenOptions = options;
            return fn({
                user: {
                    findFirst: async () => null,
                    findUnique: async () => ({ id: "user-1" }),
                    update: async () => ({ id: "user-1" }),
                },
            });
        },
    };
    await setFirstAdmin(mockPrisma, "User@Example.com");
    assert.equal(seenOptions?.isolationLevel, "Serializable");
    assert.ok(Number(seenOptions?.maxWait) >= 15000);
    assert.ok(Number(seenOptions?.timeout) >= 15000);
});

test("setFirstAdmin rejects missing accounts, promotes normalized email once, and blocks a second admin", async () => {
    await assert.rejects(
        setFirstAdmin(app.prisma, "missing@example.org"),
        err => err instanceof SetupError && /Register the account first/.test(err.message)
    );

    const password = randomBytes(16).toString("hex");
    const res = await fetch(`${app.url}/api/auth/signup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Owner", email: "owner@example.org", password }),
    });
    assert.equal(res.status, 201);

    await setFirstAdmin(app.prisma, "  OWNER@Example.org ");
    const promoted = await app.prisma.user.findUnique({ where: { email: "owner@example.org" } });
    assert.equal(promoted.role, "ADMIN");

    await assert.rejects(
        setFirstAdmin(app.prisma, "missing@example.org"),
        err => err instanceof SetupError && /An Admin already exists/.test(err.message)
    );
});

test("formatSetupError reveals actionable safe error codes without leaking credentials", () => {
    assert.equal(formatSetupError(new SetupError("Run setup from an interactive terminal.")), "Run setup from an interactive terminal.");
    const secretErr = Object.assign(new Error("postgresql://neondb_owner:SuperSecret123@ep-test.neon.tech/neondb failed"), {
        code: "P2028",
    });
    const out = formatSetupError(secretErr);
    assert.match(out, /P2028/);
    assert.ok(!out.includes("SuperSecret123"));
    assert.ok(!out.includes("neondb_owner"));
    assert.match(formatSetupError(Object.assign(new Error("down"), { code: "P1001" })), /P1001/);
    assert.equal(formatSetupError(new Error("postgresql://secret@host/db")), "Setup failed. Check your database connection and retry.");
});
