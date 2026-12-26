const { WebSocket, WebSocketServer } = require("ws");
const isUUID = require("validator/lib/isUUID");

// The socket only announces committed revisions. Scores are read via authenticated HTTP.
function attachLive(server, verifySession) {
    const sockets = new WebSocketServer({ server, path: "/api/live", maxPayload: 4096 });
    sockets.on("connection", socket => {
        let deadline = setTimeout(() => socket.close(1008), 15000);
        socket.on("close", () => clearTimeout(deadline));
        socket.on("error", () => socket.terminate());
        socket.alive = true;
        socket.on("pong", () => { socket.alive = true; });
        socket.once("message", async data => {
            try {
                const { token, matchId } = JSON.parse(data.toString());
                if (matchId !== "all" && (typeof matchId !== "string" || !isUUID(matchId))) return socket.close(1008);
                const session = await verifySession(token);
                if (!session) return socket.close(1008);
                if (socket.readyState !== WebSocket.OPEN) return;
                clearTimeout(deadline);
                deadline = setTimeout(() => socket.close(1008), Math.max(0, session.expiresAt - Date.now()));
                socket.matchId = matchId.toLowerCase();
                socket.sessionId = session.sessionId;
                socket.send(JSON.stringify({ type: "SUBSCRIBED", matchId: socket.matchId }));
            } catch {
                socket.close(1008);
            }
        });
    });
    const heartbeat = setInterval(() => {
        for (const socket of sockets.clients) {
            if (!socket.alive) socket.terminate();
            else {
                socket.alive = false;
                socket.ping();
            }
        }
    }, 30000);
    heartbeat.unref();
    server.on("close", () => clearInterval(heartbeat));

    return {
        publish(matchId, version) {
            const message = JSON.stringify({ type: "SCORE", matchId, version });
            for (const socket of sockets.clients) {
                if ((socket.matchId === matchId || socket.matchId === "all") &&
                    socket.readyState === WebSocket.OPEN) socket.send(message);
            }
        },
        revoke(sessionId) {
            for (const socket of sockets.clients) {
                if (socket.sessionId === sessionId) socket.close(1008);
            }
        },
    };
}

module.exports = { attachLive };
