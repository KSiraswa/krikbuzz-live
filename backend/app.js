const express = require("express");
const cors = require("cors");
const { createAuth } = require("./auth");
const { createCricket } = require("./cricket");
const { createRoom } = require("./room");
const { attachLive } = require("./live");
const { createAlerts } = require("./alerts");
const { configureProduction, serveFrontend, readiness } = require("./production");

function createApp(config) {
    const app = express();
    app.disable("x-powered-by");
    if (config.dist) configureProduction(app, config.proxyHops, config.commit);
    else app.use(cors());
    app.get("/api/health", (req, res) => res.json({ status: "ok" }));

    const auth = createAuth(config);
    app.locals.verifySession = auth.verifySession;
    app.use("/api", (req, res, next) => {
        res.set("Cache-Control", "no-store");
        next();
    }, express.json({ limit: "8kb" }));
    app.get("/api/ready", readiness(config.prisma));
    app.use("/api/auth", auth.router);
    app.locals.room = createRoom(config.prisma, config.gemini);
    app.locals.alerts = createAlerts(config);
    app.use("/api", auth.authenticate, createCricket(config.prisma, app.locals.room));
    app.use("/api", (req, res) => res.status(404).json({ error: "API route not found." }));
    if (config.dist) serveFrontend(app, config.dist);

    // Never return parser input, database details or stack traces to clients.
    app.use((error, req, res, next) => {
        if (res.headersSent) return next(error);
        if (error.status === 413) return res.status(413).json({ error: "Request too large." });
        if (error.status === 415) return res.status(415).json({ error: "Unsupported encoding." });
        if (error.status === 400) return res.status(400).json({ error: "Invalid request body." });
        res.status(500).json({ error: "Unable to complete the request. Please try again." });
    });
    return app;
}

function createServer(config) {
    const app = createApp(config);
    const server = require("node:http").createServer(app);
    app.locals.live = attachLive(server, app.locals.verifySession, Boolean(config.dist), app.locals.room, config, app.locals.alerts);
    server.closeLive = app.locals.live.close;
    return server;
}

module.exports = { createApp, createServer };
