const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { randomBytes } = require("node:crypto");
const path = require("node:path");
const WebSocket = require("ws");
const { createServer } = require("../app");
const { startFixture } = require("../test/fixture");

const dist = path.resolve(__dirname, "../../frontend/dist");
let app;

before(async () => { app = await startFixture(0, { dist, proxyHops: "1", commit: "a".repeat(40) }); });
after(async () => { await app?.close(); });

test("built homepage, deep links and fingerprinted assets share one origin", async () => {
    const index = await fetch(app.url);
    const html = await index.text();
    assert.equal(index.status, 200);
    assert.match(index.headers.get("content-security-policy"), /frame-ancestors 'none'/);
    assert.equal(index.headers.get("cache-control"), "no-cache");
    assert.equal(index.headers.get("x-content-type-options"), "nosniff");
    const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)];
    assert.ok(assets.some(m => m[1].endsWith(".js")));
    for (const [, asset] of assets) {
        const response = await fetch(app.url + asset);
        assert.equal(response.status, 200);
        assert.match(response.headers.get("cache-control"), /immutable/);
        assert.ok((await response.arrayBuffer()).byteLength > 0);
    }
    for (const route of ["/login", "/history", "/admin/matches/123", "/matches/abc/insights", "/starter"]) {
        const deep = await fetch(app.url + route);
        assert.equal(deep.status, 200);
        assert.equal(await deep.text(), html);
    }
    for (const route of ["/assets/missing.js", "/missing.css", "/.env", "/backend/server.js"]) {
        assert.equal((await fetch(app.url + route)).status, 404);
    }
});

test("API access checks, readiness and missing routes never return the SPA", async () => {
    const ready = await fetch(app.url + "/api/ready");
    assert.equal(ready.status, 200);
    assert.equal(ready.headers.get("x-release"), "a".repeat(40));
    assert.equal(ready.headers.get("cache-control"), "no-store");
    assert.deepEqual(await ready.json(), { status: "ready" });
    const denied = await fetch(app.url + "/api/match-centre", { headers: { Origin: "https://example.org" } });
    assert.equal(denied.status, 401);
    assert.equal(denied.headers.get("access-control-allow-origin"), null);
    const signup = await fetch(app.url + "/api/auth/signup", {
        method: "POST", headers: { "Content-Type": "application/json", "X-Forwarded-For": "192.0.2.1" },
        body: JSON.stringify({ email: "release@example.org", name: "Test", password: randomBytes(18).toString("hex") }),
    });
    assert.equal(signup.status, 201);
    const { token } = await signup.json();
    const missing = await fetch(app.url + "/api/unknown", { headers: { Authorization: "Bearer " + token } });
    assert.equal(missing.status, 404);
    assert.deepEqual(await missing.json(), { error: "API route not found." });
});

test("failed readiness check hides database errors and leaves liveness available", async t => {
    const secret = randomBytes(32).toString("hex");
    let queries = 0;
    const prisma = { $queryRaw: async () => { queries++; throw new Error(secret); } };
    const server = createServer({ prisma, secret, dist, commit: secret }).listen(0, "127.0.0.1");
    t.after(() => { server.closeLive(); server.close(); });
    await once(server, "listening");
    const url = "http://127.0.0.1:" + server.address().port;
    for (let i = 0; i < 2; i++) {
        const response = await fetch(url + "/api/ready");
        assert.equal(response.status, 503);
        assert.equal(response.headers.get("x-release"), null);
        assert.deepEqual(await response.json(), { status: "unavailable" });
    }
    assert.equal(queries, 1);
    assert.deepEqual(await (await fetch(url + "/api/health")).json(), { status: "ok" });
});

test("production rejects invalid proxy settings, missing builds and foreign browser origins", { timeout: 5000 }, async () => {
    assert.throws(() => createServer({ ...app, dist, proxyHops: "true" }), /TRUST_PROXY_HOPS/);
    assert.throws(() => createServer({ ...app, dist: path.join(dist, "missing") }), /Build the React/);
    const socket = new WebSocket(app.url.replace("http:", "ws:") + "/api/live", { origin: "https://example.org" });
    assert.equal((await once(socket, "close"))[0], 1008);
});
