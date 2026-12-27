const prisma = require("./db");
const path = require("node:path");
const { createServer } = require("./app");
const server = createServer({
    commit: process.env.RAILWAY_GIT_COMMIT_SHA,
    prisma, secret: process.env.JWT_SECRET, proxyHops: process.env.TRUST_PROXY_HOPS,
    redisUrl: process.env.REDIS_URL,
    vapid: {
        subject: process.env.VAPID_SUBJECT, publicKey: process.env.VAPID_PUBLIC_KEY,
        privateKey: process.env.VAPID_PRIVATE_KEY,
    },
    gemini: {
        apiKey: process.env.GEMINI_API_KEY,
        model: process.env.GEMINI_MODEL,
    },
    dist: process.env.NODE_ENV === "production" ? path.resolve(__dirname, "../frontend/dist") : null,
});
const port = Number(process.env.PORT || 5000);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid PORT.");

server.listen(port, process.env.HOST || "0.0.0.0", () => {
    console.log(`Server running on port ${port}`);
});

let closing = false;
function shutdown() {
    if (closing) return;
    closing = true;
    setTimeout(() => process.exit(1), 15000).unref();
    server.close(async () => {
        try {
            await prisma.$disconnect();
        } catch {
            process.exitCode = 1;
        }
    });
    server.closeLive();
}
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
