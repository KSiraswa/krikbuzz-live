// Prisma CLI speaks PostgreSQL over TCP. On networks where port 5432
// is unavailable, carry that connection over Neon's secure WebSocket.
const net = require("node:net");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { neonConfig } = require("@neondatabase/serverless");
const WebSocket = require("ws");
const config = require("../prisma.config");

function forward(socket, endpoint) {
    const ws = new WebSocket(endpoint, { handshakeTimeout: 15000 });
    ws.on("error", () => socket.destroy());
    ws.on("close", () => socket.destroy());
    socket.on("error", () => socket.destroy());
    socket.on("close", () => ws.terminate());
    ws.once("open", () => {
        const stream = WebSocket.createWebSocketStream(ws);
        stream.on("error", () => socket.destroy());
        socket.pipe(stream).pipe(socket);
    });
}

async function migrate(action) {
    if (!["status", "deploy"].includes(action)) throw new Error("Unknown action");
    const url = new URL(config.datasource.url);
    if (!url.hostname.endsWith(".neon.tech") || !["postgres:", "postgresql:"].includes(url.protocol)) {
        throw new Error("Expected a Neon PostgreSQL URL");
    }

    const endpoint = "wss://" + neonConfig.wsProxy(url.hostname, 5432);
    const connections = new Set();
    const server = net.createServer((socket) => {
        connections.add(socket);
        socket.on("close", () => connections.delete(socket));
        forward(socket, endpoint);
    });

    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    try {
        // Only the local hop uses plain TCP. TLS is provided by WSS to Neon.
        url.hostname = "127.0.0.1";
        url.port = String(server.address().port);
        url.search = "?sslmode=disable&connect_timeout=20";
        const cli = spawn(process.execPath, [require.resolve("prisma/build/index.js"), "migrate", action], {
            env: { ...process.env, DATABASE_URL: url.href },
            stdio: "inherit",
            windowsHide: true,
        });
        const [code] = await once(cli, "close");
        process.exitCode = code ?? 1;
    } finally {
        server.close();
        for (const socket of connections) socket.destroy();
    }
}

migrate(process.argv[2]).catch(() => {
    console.error("Could not run Prisma Migrate. Check your Neon DATABASE_URL and network connection.");
    process.exitCode = 1;
});
