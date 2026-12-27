const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID, randomBytes } = require("node:crypto");
const { setImmediate } = require("node:timers/promises");
const webpush = require("web-push");
const { createAlerts, subscription } = require("../alerts");
const { startFixture } = require("./fixture");

const vapid = { ...webpush.generateVAPIDKeys(), subject: "mailto:test@example.org" };
const value = {
    endpoint: "https://fcm.googleapis.com/fcm/send/example",
    keys: { p256dh: webpush.generateVAPIDKeys().publicKey, auth: randomBytes(16).toString("base64url") },
};

test("only authenticated opt-ins receive new wickets, and push failures do not affect scoring", async t => {
    const sent = [];
    const app = await startFixture(0, { vapid, sendPush(subscription, data, options) {
        const request = webpush.generateRequestDetails(subscription, data, options);
        sent.push({ encrypted: Boolean(request.body?.length && request.headers.Authorization), data: JSON.parse(data) });
        throw Object.assign(new Error("expired subscription"), { statusCode: 410 });
    } });
    t.after(() => app.close());
    const path = app.url + "/api/matches/demo/";
    assert.equal((await fetch(path + "alerts")).status, 401);
    const email = "alert@example.org";
    const response = await fetch(app.url + "/api/auth/signup", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password: randomUUID(), name: "Demo fan" }),
    });
    const { token } = await response.json();
    const headers = { Authorization: "Bearer " + token, "Content-Type": "application/json" };
    const post = (route, body) => fetch(path + route, { method: "POST", headers, body: JSON.stringify(body) });
    const settings = async () => (await fetch(path + "alerts", { headers })).json();
    assert.deepEqual(await settings(), { publicKey: vapid.publicKey, active: false });
    const invalid = { ...value, endpoint: "https://127.0.0.1/test" };
    assert.equal((await post("alerts", { subscription: invalid })).status, 400);
    assert.equal((await post("alerts", { subscription: value })).status, 200);
    assert.equal((await settings()).active, true);
    await app.prisma.user.update({ where: { email }, data: { role: "ADMIN" } });
    for (let i = 0; i < 12; i++) {
        const { ball } = await (await post("simulate", {})).json();
        await setImmediate();
        if (ball.wicket) break;
        assert.equal(sent.length, 0);
    }
    assert.equal(sent.length, 1);
    assert.equal(sent[0].encrypted, true);
    assert.equal(sent[0].data.wickets, 1);
    assert.equal((await settings()).active, false);
    await post("alerts", { subscription: value });
    await post("alerts", { enabled: false });
    assert.equal((await settings()).active, false);
});

test("push validation accepts Chrome, Firefox, Safari and Edge push hosts and rejects unsafe URLs", () => {
    for (const endpoint of [
        "https://fcm.googleapis.com/fcm/send/abc",
        "https://updates.push.services.mozilla.com/wpush/v2/abc",
        "https://web.push.apple.com/Q/abc",
        "https://wns2-bl2p.notify.windows.com/w/?token=abc",
    ]) {
        assert.ok(subscription({ endpoint, keys: value.keys }), endpoint);
    }
    for (const endpoint of [
        "http://fcm.googleapis.com/fcm/send/abc",
        "https://fcm.googleapis.com:8443/fcm/send/abc",
        "https://user:pass@fcm.googleapis.com/fcm/send/abc",
        "https://evil.example.org/push",
    ]) {
        assert.equal(subscription({ endpoint, keys: value.keys }), null, endpoint);
    }
});

test("alerts are scoped to a match, deduplicated by sequence and cleared on revocation", async () => {
    const sent = [];
    const alerts = createAlerts({ vapid, sendPush: (_, data) => sent.push(JSON.parse(data)) });
    const req = { sessionId: randomUUID(), sessionExpiresAt: Date.now() + 60000 };
    alerts.register(req, "demo", value, 7);
    const score = { runs: 12, wickets: 1 };
    alerts.notify("other", 8, score);
    for (const seq of [7, 8, 8]) alerts.notify("demo", seq, score);
    await setImmediate();
    alerts.remove(req.sessionId);
    alerts.notify("demo", 9, score);
    await setImmediate();
    assert.deepEqual(sent, [{ matchId: "demo", version: 8, ...score }]);
});

test("demo wicket notifications still fire when a tick jumps across deliveries", async () => {
    const sent = [];
    let now = 0;
    const { createDemo } = require("../demo");
    const { attachLive } = require("../live");
    const { createRoom } = require("../room");
    const http = require("node:http");
    const app = await startFixture(0);
    try {
        const room = createRoom(app.prisma);
        room.demo = createDemo(app.prisma, () => now);
        await room.demo.ready();
        const alerts = createAlerts({ vapid, sendPush: (_, data) => sent.push(JSON.parse(data)) });
        const server = http.createServer();
        const live = attachLive(server, async () => null, false, room, {}, alerts);
        let wicketSeq = 0;
        for (let seq = 1; seq <= 20; seq++) {
            if (room.demo.ball(seq).wicket) { wicketSeq = seq; break; }
        }
        assert.ok(wicketSeq > 2);
        alerts.register({ sessionId: "s1", sessionExpiresAt: Date.now() + 60000 }, "demo", value, 1);
        now = 2000;
        live.advance(); // previous = 2
        now = 2000 * wicketSeq; // jump straight to wicketSeq + 1
        live.advance();
        await setImmediate();
        assert.equal(sent.length, 1);
        assert.equal(sent[0].version, wicketSeq);
        live.close();
    } finally {
        await app.close();
    }
});
