const { randomUUID, createHmac } = require("node:crypto");
const Redis = require("ioredis");

// Only application events cross the relay. Never publish tokens or push endpoints.
function createRelay({ redisUrl, secret }, receive, resync) {
    if (!redisUrl) return null;
    const source = randomUUID();
    const channel = "krikbuzz:" + createHmac("sha256", secret).update("live:v1").digest("hex");
    const pub = new Redis(redisUrl, { maxRetriesPerRequest: 1, enableOfflineQueue: false });
    const sub = pub.duplicate({ enableOfflineQueue: true });
    let stopped = false;
    for (const client of [pub, sub]) {
        client.on("error", () => { /* Never log connection details. */ });
    }
    sub.on("message", (topic, raw) => {
        if (topic !== channel) return;
        try {
            const event = JSON.parse(raw);
            if (event.source !== source) receive(event);
        } catch { /* Ignore malformed messages. */ }
    });
    // Force re-authentication and replay if a message may have been missed.
    sub.on("close", () => { if (!stopped) resync(); });
    sub.subscribe(channel).catch(() => { if (!stopped) resync(); });
    return {
        publish(event) {
            if (pub.status !== "ready") return;
            pub.publish(channel, JSON.stringify({ ...event, source })).catch(() => {});
        },
        close() {
            stopped = true;
            sub.disconnect();
            pub.disconnect();
        },
    };
}

module.exports = { createRelay };
