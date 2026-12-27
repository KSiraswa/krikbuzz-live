const { WebSocket, WebSocketServer } = require("ws");
const isUUID = require("validator/lib/isUUID");
const { cursor } = require("./room");
const { createRelay } = require("./relay");

function send(socket, data) {
    if (socket.readyState !== WebSocket.OPEN) return;
    if (socket.bufferedAmount > 1024 * 1024) return socket.close(1013);
    socket.send(JSON.stringify(data));
}

function attachLive(server, verifySession, sameOrigin, room, config, alerts) {
    const sockets = new WebSocketServer({ server, maxPayload: 4096 });
    // One drain per subscriber. Re-read after a concurrent commit rather than
    // interleaving a new live ball with an earlier page of replay.
    async function drain(socket) {
        socket.dirty = true;
        if (socket.reading) return;
        socket.reading = true;
        try {
            while (socket.dirty && socket.readyState === WebSocket.OPEN) {
                socket.dirty = false;
                const page = await room.history(socket.matchId, socket.since);
                for (const ball of page.balls) send(socket, ball);
                socket.since = page.hasMore ? page.balls.at(-1).seq : page.latest;
                if (page.hasMore) socket.dirty = true;
            }
            if (!socket.subscribed) {
                socket.subscribed = true;
                send(socket, { type: "SUBSCRIBED", matchId: socket.matchId, seq: socket.since });
            }
        } catch {
            socket.close(1011);
        } finally {
            socket.reading = false;
        }
    }
    sockets.on("connection", (socket, request) => {
        socket.on("error", () => socket.terminate());
        const { origin, host, authorization } = request.headers;
        if (sameOrigin && origin && origin !== "https://" + host && origin !== "http://" + host) {
            return socket.close(1008);
        }
        if (!URL.canParse(request.url, "http://localhost")) return socket.close(1008);
        const url = new URL(request.url, "http://localhost");
        socket.stream = url.pathname === "/ws";
        if (!socket.stream && url.pathname !== "/api/live") return socket.close(1008);
        let deadline = setTimeout(() => socket.close(1008), 15000);
        socket.on("close", () => clearTimeout(deadline));
        socket.alive = true;
        socket.on("pong", () => { socket.alive = true; });
        async function subscribe(data) {
            try {
                const frame = JSON.parse(data.toString());
                const matchId = socket.stream ? url.searchParams.get("matchId") : frame.matchId;
                if (!(matchId === "demo" || (!socket.stream && matchId === "all") ||
                    (typeof matchId === "string" && isUUID(matchId)))) return socket.close(1008);
                const session = await verifySession(frame.token);
                if (!session) return socket.close(1008);
                socket.sessionId = session.sessionId;
                socket.since = url.searchParams.has("since") ? cursor(url.searchParams.get("since")) : null;
                if (matchId === "demo") await room.demo.ready();
                else if (socket.stream) await room.check(matchId);
                if (socket.readyState !== WebSocket.OPEN) return;
                clearTimeout(deadline);
                deadline = setTimeout(() => socket.close(1008), Math.max(0, session.expiresAt - Date.now()));
                socket.matchId = matchId.toLowerCase();
                if (socket.stream) return drain(socket);
                socket.since = room.demo.version();
                send(socket, { type: "SUBSCRIBED", matchId: socket.matchId });
            } catch {
                socket.close(1008);
            }
        }
        const token = /^Bearer (\S+)$/i.exec(authorization || "")?.[1];
        if (socket.stream && token) subscribe(JSON.stringify({ token }));
        else socket.once("message", subscribe);
    });

    let previous = 0;
    function tick() {
        const version = room.demo.version();
        if (version > previous && alerts.watching("demo")) {
            const start = previous > 0 ? Math.max(previous + 1, version - 20) : version;
            for (let seq = start; seq <= version; seq++) {
                const ball = room.demo.ball(seq);
                if (ball.wicket) alerts.notify("demo", seq, ball);
            }
        }
        previous = version;
        for (const socket of sockets.clients) {
            if (socket.matchId !== "demo" || socket.since >= version) continue;
            if (socket.stream) drain(socket);
            else {
                socket.since = version;
                send(socket, { type: "SCORE", matchId: "demo", version });
            }
        }
    }
    const playback = setInterval(tick, 100);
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
    playback.unref();
    function stop() {
        clearInterval(heartbeat);
        clearInterval(playback);
        relay?.close();
        alerts.close();
    }
    server.on("close", stop);

    function receive({ type, matchId, version, message, sessionId, advances, wicket }) {
        if (type === "publish") {
            room.invalidate(matchId);
            if (wicket) alerts.notify(matchId, version, wicket);
            for (const socket of sockets.clients) {
                if (socket.matchId !== matchId && socket.matchId !== "all") continue;
                send(socket, { type: "SCORE", matchId, version });
                if (socket.stream) drain(socket);
            }
        } else if (type === "chat") {
            for (const socket of sockets.clients) {
                if (socket.matchId === matchId) send(socket, { type: "chat", matchId, message });
            }
        } else if (type === "revoke") {
            alerts.remove(sessionId);
            for (const socket of sockets.clients) {
                if (socket.sessionId === sessionId) socket.close(1008);
            }
        } else if (type === "advance") {
            room.demo.sync(advances);
            tick();
        }
    }
    const relay = createRelay(config, receive, () => {
        for (const socket of sockets.clients) socket.close(1012);
    });
    function emit(event) {
        receive(event);
        relay?.publish(event);
    }
    return {
        publish: (matchId, version, wicket) => emit({ type: "publish", matchId, version, wicket }),
        chat: (matchId, message) => emit({ type: "chat", matchId, message }),
        revoke: sessionId => emit({ type: "revoke", sessionId }),
        advance: () => emit({ type: "advance", advances: room.demo.advances() }),
        close() {
            stop();
            sockets.close();
            for (const socket of sockets.clients) socket.close(1001);
        },
    };
}

module.exports = { attachLive };
