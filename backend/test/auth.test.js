const { test, before, after } = require("node:test");
const { once } = require("node:events");
const assert = require("node:assert/strict");
const { randomBytes, randomUUID } = require("node:crypto");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");
const { createApp } = require("../app");
const { startFixture } = require("./fixture");

let app;
before(async () => { app = await startFixture(); });
after(async () => { await app?.close(); });
const password = randomBytes(18).toString("hex");
const person = { name: "  Alex  ", email: "  Fan@Example.org ", password };

test("server rejects missing or short JWT secrets", () => {
    assert.throws(() => createApp({ prisma: app.prisma }), /JWT_SECRET/);
    assert.throws(() => createApp({ prisma: app.prisma, secret: "short" }), /JWT_SECRET/);
});

async function request(path, status, { body, token, raw } = {}) {
    const post = body !== undefined || raw !== undefined || path === "logout";
    const res = await fetch(app.url + "/api/auth/" + path, {
        method: post ? "POST" : "GET",
        headers: {
            "Content-Type": "application/json",
            ...(token && { Authorization: "Bearer " + token }),
        },
        body: raw ?? JSON.stringify(body),
    });
    const text = await res.text();
    assert.equal(res.status, status, path + " status");
    assert.equal(res.headers.get("cache-control"), "no-store");
    assert.ok(!text.includes(password) && !text.includes("passwordHash") && !text.includes(app.secret));
    return text && JSON.parse(text);
}

test("health endpoint keeps its original response", async () => {
    const res = await fetch(app.url + "/api/health");
    assert.deepEqual(await res.json(), { status: "ok" });
});

test("repeated invalid login requests are rate limited", async (t) => {
    const server = createApp(app).listen(0, "127.0.0.1");
    t.after(() => server.close());
    await once(server, "listening");
    const url = "http://127.0.0.1:" + server.address().port + "/api/auth/login";
    for (let i = 1; i <= 21; i++) {
        const res = await fetch(url, { method: "POST" });
        assert.equal(res.status, i > 20 ? 429 : 400);
        await res.text();
    }
});

test("signup forces Fan, normalizes identity and stores only a bcrypt hash", async () => {
    const { token, user } = await request("signup", 201, { body: { ...person, role: "ADMIN" } });
    assert.deepEqual(Object.keys(user).sort(), ["createdAt", "email", "id", "name", "role"]);
    assert.equal(user.role, "FAN");
    assert.equal(user.name, "Alex");
    assert.equal(user.email, "fan@example.org");
    const claims = jwt.verify(token, app.secret);
    assert.equal(claims.sub, user.id);
    assert.equal(claims.exp - claims.iat, 3600);
    assert.ok(!JSON.stringify(claims).includes(password));
    const stored = await app.prisma.user.findUnique({ where: { id: user.id } });
    assert.ok(await bcrypt.compare(password, stored.passwordHash));
    assert.equal(bcrypt.getRounds(stored.passwordHash), 12);
    assert.deepEqual((await request("me", 200, { token })).user, user);
    await request("admin", 403, { token });
});

test("concurrent signup enforces unique normalized emails", async () => {
    const body = { ...person, email: "race@example.org" };
    const responses = await Promise.all([body, { ...body, email: " Race@EXAMPLE.org " }].map(
        data => fetch(app.url + "/api/auth/signup", {
            method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
        })
    ));
    assert.deepEqual(responses.map(r => r.status).sort(), [201, 409]);
    assert.equal(await app.prisma.user.count({ where: { email: body.email } }), 1);
});

test("login returns a separate session, logout revokes just that session", async () => {
    const body = { ...person, email: "login@example.org" };
    const first = await request("signup", 201, { body });
    const { token, user } = await request("login", 200, { body: { email: "LOGIN@example.org", password } });
    assert.deepEqual(user, first.user);
    assert.ok(token && token !== first.token);
    await request("logout", 204, { token });
    await request("me", 401, { token });
    await request("me", 200, { token: first.token });
    const wrong = await request("login", 401, { body: { ...body, password: randomUUID() } });
    const missing = await request("login", 401, { body: { ...body, email: "missing@example.org" } });
    assert.deepEqual(wrong, missing);
});

test("Admin access follows the current database role", async () => {
    const body = { ...person, email: "roles@example.org" };
    const { user, token } = await request("signup", 201, { body });
    const where = { id: user.id };
    await app.prisma.user.update({ where, data: { role: "ADMIN" } });
    assert.equal((await request("admin", 200, { token })).user.role, "ADMIN");
    await app.prisma.user.update({ where, data: { role: "FAN" } });
    await request("admin", 403, { token });
});

test("protected routes reject missing, malformed, incorrectly signed and expired tokens", async () => {
    await request("me", 401);
    await request("logout", 401);
    await request("admin", 401, { token: "invalid" });
    const { token } = await request("signup", 201, { body: { ...person, email: "jwt@example.org" } });
    const claims = jwt.decode(token);
    await request("me", 401, { token: jwt.sign(claims, randomBytes(32)) });
    await request("me", 401, { token: jwt.sign({ ...claims, exp: 1 }, app.secret) });
});

test("bad input, oversized bcrypt values and malformed JSON are rejected", async () => {
    for (const invalid of [{ name: " " }, { email: "bad" }, { password: "short" },
        { password: "🚀".repeat(19) }, { email: {} }, { name: "a".repeat(81) }]) {
        await request("signup", 400, { body: { ...person, ...invalid } });
    }
    await request("login", 400, { body: {} });
    await request("login", 400, { raw: '{"password":"' + password });
    await request("signup", 413, { raw: "x".repeat(9000) });
});
