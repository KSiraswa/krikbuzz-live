const { test } = require("node:test");
const assert = require("node:assert/strict");
const net = require("node:net");
const { once } = require("node:events");
const { randomBytes } = require("node:crypto");
const WebSocket = require("ws");
const { createRelay } = require("../relay");
const { startFixture } = require("./fixture");

function bulk(str) {
    return `$${Buffer.byteLength(str)}\r\n${str}\r\n`;
}

function startMockRedis() {
    const subscribers = new Map();
    const sockets = new Set();
    let subWaiters = [];
    const server = net.createServer(socket => {
        sockets.add(socket);
        socket.on("close", () => {
            sockets.delete(socket);
            for (const set of subscribers.values()) set.delete(socket);
        });
        let buffer = Buffer.alloc(0);
        socket.on("data", chunk => {
            buffer = Buffer.concat([buffer, chunk]);
            while (buffer.length > 0) {
                if (buffer[0] !== 42) break; // '*'
                const nl = buffer.indexOf("\r\n");
                if (nl === -1) break;
                const count = Number(buffer.subarray(1, nl).toString());
                let pos = nl + 2;
                const args = [];
                let incomplete = false;
                for (let i = 0; i < count; i++) {
                    if (buffer[pos] !== 36) { incomplete = true; break; } // '$'
                    const lenEnd = buffer.indexOf("\r\n", pos);
                    if (lenEnd === -1) { incomplete = true; break; }
                    const len = Number(buffer.subarray(pos + 1, lenEnd).toString());
                    const dataStart = lenEnd + 2;
                    const dataEnd = dataStart + len;
                    if (buffer.length < dataEnd + 2) { incomplete = true; break; }
                    args.push(buffer.subarray(dataStart, dataEnd).toString("utf8"));
                    pos = dataEnd + 2;
                }
                if (incomplete) break;
                buffer = buffer.subarray(pos);
                const cmd = (args[0] || "").toUpperCase();
                if (cmd === "HELLO") socket.write("*0\r\n");
                else if (cmd === "PING") socket.write("+PONG\r\n");
                else if (cmd === "INFO") socket.write(bulk("# Server\r\nredis_version:7.2.0\r\n"));
                else if (cmd === "SUBSCRIBE") {
                    const ch = args[1];
                    if (!subscribers.has(ch)) subscribers.set(ch, new Set());
                    subscribers.get(ch).add(socket);
                    socket.write(`*3\r\n${bulk("subscribe")}${bulk(ch)}:${subscribers.get(ch).size}\r\n`);
                    const waiters = subWaiters;
                    subWaiters = [];
                    for (const resolve of waiters) resolve();
                } else if (cmd === "PUBLISH") {
                    const [ch, msg] = [args[1], args[2]];
                    const list = subscribers.get(ch) || new Set();
                    const payload = `*3\r\n${bulk("message")}${bulk(ch)}${bulk(msg)}`;
                    for (const target of list) target.write(payload);
                    socket.write(`:${list.size}\r\n`);
                } else {
                    socket.write("+OK\r\n");
                }
            }
        });
    });
    return {
        async listen() {
            server.listen(0, "127.0.0.1");
            await once(server, "listening");
            return "redis://127.0.0.1:" + server.address().port;
        },
        waitForSubscribers(min) {
            const total = () => [...subscribers.values()].reduce((n, s) => n + s.size, 0);
            if (total() >= min) return Promise.resolve();
            return new Promise(resolve => {
                const check = () => total() >= min ? resolve() : subWaiters.push(check);
                subWaiters.push(check);
            });
        },
        dropAll() {
            for (const s of sockets) s.destroy();
        },
        async close() {
            for (const s of sockets) s.destroy();
            await new Promise(resolve => server.close(resolve));
        },
    };
}

test("createRelay returns null when REDIS_URL is absent", () => {
    assert.equal(createRelay({ secret: "x".repeat(32) }, () => {}, () => {}), null);
});

test("Redis relay fans out chat and events across instances and forces resync on drop", async t => {
    const redis = startMockRedis();
    const redisUrl = await redis.listen();
    t.after(() => redis.close());

    const appA = await startFixture(0, { redisUrl });
    const appB = await startFixture(0, { redisUrl });
    t.after(async () => { await appA.close(); await appB.close(); });

    const receivedB = [];
    const relayA = createRelay({ redisUrl, secret: appA.secret }, () => {}, () => {});
    const relayB = createRelay({ redisUrl, secret: appA.secret }, e => receivedB.push(e), () => {});
    t.after(() => { relayA.close(); relayB.close(); });
    await redis.waitForSubscribers(4);

    // Wait for pub client ready state on relayA before publishing.
    for (let i = 0; i < 30 && !receivedB.length; i++) {
        relayA.publish({ type: "chat", matchId: "demo", message: { id: 1, text: "Hi from A" } });
        if (!receivedB.length) await new Promise(r => setTimeout(r, 30));
    }
    assert.equal(receivedB[0]?.type, "chat");
    assert.equal(receivedB[0]?.message.text, "Hi from A");

    // Exercise live socket closure (1012) on Redis disconnect for deterministic client resync.
    const signup = await fetch(appA.url + "/api/auth/signup", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Relay Fan", email: "relay@example.org", password: randomBytes(16).toString("hex") }),
    });
    const { token } = await signup.json();
    const ws = new WebSocket(appA.url.replace("http:", "ws:") + "/ws?matchId=demo", {
        headers: { Authorization: "Bearer " + token },
    });
    t.after(() => ws.terminate());
    await once(ws, "message"); // SUBSCRIBED
    const closed = once(ws, "close");
    redis.dropAll();
    const [code] = await closed;
    assert.equal(code, 1012);
});
