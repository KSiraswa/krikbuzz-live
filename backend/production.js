const express = require("express");
const fs = require("node:fs");
const path = require("node:path");

function configureProduction(app, proxyHops = "0", commit) {
    if (!/^[0-9]$/.test(proxyHops)) throw new Error("Set TRUST_PROXY_HOPS to a digit from 0 to 9.");
    if (Number(proxyHops)) app.set("trust proxy", Number(proxyHops));
    app.use((req, res, next) => {
        if (typeof commit === "string" && /^[a-f0-9]{40}$/.test(commit)) res.set("X-Release", commit);
        res.set({
            "Content-Security-Policy": "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; " +
                "object-src 'none'; form-action 'self'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'",
            "X-Content-Type-Options": "nosniff",
            "X-Frame-Options": "DENY",
            "Referrer-Policy": "no-referrer",
            "Permissions-Policy": "camera=(), microphone=(self), geolocation=()",
        });
        next();
    });
}

function serveFrontend(app, dist) {
    const index = path.join(dist, "index.html");
    if (!fs.existsSync(index)) throw new Error("Build the React frontend before starting production.");
    // Only Vite's fingerprinted assets may be cached across releases.
    app.use("/assets", express.static(path.join(dist, "assets"), {
        immutable: true, maxAge: "1y", index: false, redirect: false,
    }));
    app.use("/assets", (req, res) => res.sendStatus(404));
    app.use(express.static(dist, { index: false, redirect: false, maxAge: 0 }));
    app.get(/^[^.]*$/, (req, res, next) => {
        if (!req.accepts("html")) return next();
        res.set("Cache-Control", "no-cache").sendFile(index);
    });
    app.use((req, res) => res.sendStatus(404));
}

function readiness(prisma) {
    // Share a single check across concurrent probes. Never return records or driver errors.
    let pending;
    let until = 0;
    return async (req, res) => {
        if (!pending || Date.now() >= until) {
            until = Infinity;
            pending = (async () => {
                try {
                    await prisma.$queryRaw`SELECT 1 FROM "User", "AuthSession", "Match", "ScoreEvent",
                        "DemoStream", "ChatMessage", "QuizEntry", "Prediction" LIMIT 0`;
                    return true;
                } catch {
                    return false;
                } finally {
                    until = Date.now() + 5000;
                }
            })();
        }
        const ready = await pending;
        res.status(ready ? 200 : 503).json({ status: ready ? "ready" : "unavailable" });
    };
}

module.exports = { configureProduction, serveFrontend, readiness };
