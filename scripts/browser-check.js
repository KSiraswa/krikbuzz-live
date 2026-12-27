const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const path = require("node:path");
const { chromium } = require("playwright-core");
const { startFixture } = require("../backend/test/fixture");
const { setFirstAdmin } = require("../backend/scripts/first-admin");

let step = "starting the isolated server";

async function setupGame(api) {
    const email = "manager@example.org";
    const password = randomBytes(16).toString("hex");
    const signup = await fetch(api.url + "/api/auth/signup", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Manager", email, password }),
    });
    assert.equal(signup.status, 201);
    const { token } = await signup.json();
    await setFirstAdmin(api.prisma, email);

    async function squad(code, city) {
        const team = await api.prisma.team.create({ data: {
            city, name: city + " XI", code,
            players: { create: Array.from({ length: 11 }, (_, i) => ({
                name: code + " Player " + (i + 1), jerseyNumber: i + 1,
                role: ["BATTER", "BOWLER", "WICKET_KEEPER", "ALL_ROUNDER"][i % 4],
            })) },
        }, include: { players: { orderBy: { jerseyNumber: "asc" } } } });
        return { id: team.id, xi: team.players.map(player => player.id) };
    }

    const home = await squad("MUM", "Mumbai");
    const away = await squad("PUN", "Pune");
    const match = await api.prisma.match.create({ data: {
        homeTeamId: home.id, awayTeamId: away.id, venue: "Central Oval",
        startsAt: new Date("2099-07-01T12:00:00Z"), format: "T20",
    } });
    async function send(route, body, method = "POST") {
        const response = await fetch(api.url + "/api/matches/" + match.id + "/" + route, {
            method, headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
            body: JSON.stringify(body),
        });
        assert.ok(response.ok, route + " status " + response.status);
        return response.json();
    }
    await send("setup", {
        version: 0, homeXI: home.xi, awayXI: away.xi, toss: { winnerId: home.id, decision: "BAT" },
        opening: { strikerId: home.xi[0], nonStrikerId: home.xi[1], bowlerId: away.xi[0] },
    }, "PUT");
    await send("score", { version: 0, type: "START", setupVersion: 1 });
    return { email, password, matchId: match.id, score: (version, action) => send("score", { version, ...action }) };
}

async function run() {
    const dist = path.resolve(__dirname, "../frontend/dist");
    const api = await startFixture(0, { dist, proxyHops: "1" });
    let browser;
    try {
        step = "opening Chrome";
        browser = await chromium.launch({ channel: "chrome", headless: true });
        const page = await browser.newPage({ viewport: { width: 1366, height: 800 } });
        page.setDefaultTimeout(12000);
        const errors = [];
        page.on("pageerror", error => errors.push(error.name));
        await page.exposeFunction("recordPolicyError", (directive, scheme) => {
            console.error("CSP", directive, scheme);
            errors.push("CSP " + directive + " " + scheme);
        });
        await page.addInitScript(() => {
            document.addEventListener("securitypolicyviolation", event => {
                const scheme = event.blockedURI.match(/^([a-z]+):/)?.[1] || "inline";
                window.recordPolicyError(event.effectiveDirective, scheme);
            });
        });
        let notices = 0;
        page.on("websocket", socket => socket.on("framereceived", ({ payload }) => {
            if (String(payload).includes('"SCORE"')) notices++;
        }));

        step = "creating test teams and fixture";
        const manager = await setupGame(api);
        const { score } = manager;
        const password = randomBytes(16).toString("hex");
        async function submitCredentials() {
            await page.locator("#email").fill("fan@example.org");
            await page.locator("#password").fill(password);
            await page.locator("button.primary").click();
            await page.waitForURL(api.url + "/");
        }

        step = "registration and protected routes";
        await page.goto(api.url + "/history");
        await page.waitForURL(api.url + "/login");
        await page.getByText("Create an account").click();
        await page.locator("#name").fill("Fan");
        await submitCredentials();
        await page.getByRole("link", { name: "Match history" }).click();
        await page.getByRole("heading", { name: "Match history" }).waitFor();
        await page.getByRole("link", { name: "Match centre", exact: true }).last().click();
        await page.locator(".feature").getByText("Live score").click();
        await page.locator(".score-nav .online").waitFor();
        assert.equal(await page.locator(".scoring-pad").count(), 0);

        step = "live delivery, reload and scoring correction";
        await score(1, { type: "BALL", runs: 4 });
        await page.locator(".score-total").getByText("4/0").waitFor();
        await page.getByText("Ask AI").click();
        await page.locator(".assistant-answer").waitFor();
        await page.reload();
        await page.locator(".assistant-answer").getByText(/4\/0/).waitFor();
        await page.getByText("Connected", { exact: true }).waitFor();
        await score(2, { type: "UNDO" });
        await page.locator(".assistant-answer").getByText(/0\/0/).waitFor();
        step = "admin dashboard, manual scoring and undo in a second browser context";
        const admin = await browser.newPage();
        admin.setDefaultTimeout(12000);
        await admin.goto(api.url + "/login");
        await admin.locator("#email").fill(manager.email);
        await admin.locator("#password").fill(manager.password);
        await admin.locator("button.primary").click();
        await admin.getByRole("link", { name: "Admin", exact: true }).click();
        await admin.getByRole("heading", { name: "Admin dashboard" }).waitFor();
        await admin.goto(api.url + "/matches/" + manager.matchId + "/live");
        await admin.locator(".run-pad").getByRole("button", { name: "6" }).click();
        await page.locator(".assistant-answer").getByText(/6\/0/).waitFor();
        admin.once("dialog", dialog => dialog.accept());
        await admin.getByRole("button", { name: "Undo last action" }).click();
        await page.locator(".assistant-answer").getByText(/0\/0/).waitFor();
        await admin.close();
        step = "checking WebSocket notifications";
        assert.ok(notices >= 2);

        step = "checking Ask AI status badges and fallback states";
        await page.getByLabel("Match question").fill("How many sixes did Sachin hit?");
        await page.getByLabel("Ask question").click();
        await page.locator(".answer-badge.unsupported", { hasText: "Unsupported question" }).waitFor();
        await page.locator(".assistant-answer p", { hasText: /No matching player/ }).waitFor();
        await page.route("**/api/matches/*/ask", route => route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({ answer: "Both openers are starting out cleanly.", innings: 1, version: 1, status: "answered", source: "gemini" }),
        }));
        await page.getByLabel("Match question").fill("Compare both openers");
        await page.getByLabel("Ask question").click();
        await page.locator(".answer-badge.answered", { hasText: "Gemini fallback" }).waitFor();
        await page.locator(".assistant-answer p", { hasText: /Both openers/ }).waitFor();
        await page.unroute("**/api/matches/*/ask");
        await page.route("**/api/matches/*/ask", route => route.abort());
        await page.getByLabel("Match question").fill("Compare both teams overall");
        await page.getByLabel("Ask question").click();
        await page.locator(".answer-badge.unavailable", { hasText: "AI service unavailable" }).waitFor();
        await page.unroute("**/api/matches/*/ask");

        step = "testing voice transcript and microphone denial with a browser test double";
        await page.addInitScript(() => {
            window.SpeechRecognition = class {
                start() {
                    queueMicrotask(() => {
                        if (window.denyVoice) this.onerror({ error: "not-allowed" });
                        else this.onresult({ results: [[{ transcript: "What is the score?" }]] });
                        this.onend();
                    });
                }
                abort() { this.onend(); }
            };
        });
        await page.reload();
        await page.getByLabel("Ask by voice").click();
        await page.locator(".assistant-answer strong", { hasText: "What is the score?" }).waitFor();
        await page.locator(".assistant-answer p", { hasText: /0\/0/ }).waitFor();
        await page.evaluate(() => { window.denyVoice = true; });
        await page.getByLabel("Ask by voice").click();
        await page.getByText(/Voice input unavailable/).waitFor();

        step = "mobile layout, logout and login";
        await page.setViewportSize({ width: 320, height: 720 });
        await page.evaluate(() => document.fonts.ready);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        await page.getByRole("link", { name: "Account" }).click();
        await page.getByRole("button", { name: "Log out" }).click();
        await page.waitForURL(api.url + "/login");
        await submitCredentials();
        await page.locator(".feature").waitFor();
        step = "demo, fan chat and scoring quiz";
        await page.locator(".demo-link").click();
        await page.locator(".score-nav .online").waitFor();
        const firstScore = await page.locator(".score-total").textContent();
        await page.waitForFunction(score => document.querySelector(".score-total").textContent !== score,
            firstScore, { timeout: 8000 });
        const text = "<em>Great shot</em>";
        await page.getByLabel("Chat message").fill(text);
        await page.getByLabel("Send message").click();
        await page.getByRole("log").getByText(text, { exact: true }).waitFor();
        assert.equal(await page.locator(".chat-log em").count(), 0);
        await page.locator(".prediction-options button").first().click();
        await page.locator(".prediction-status").first().waitFor();
        await page.locator(".quiz-options button").first().click();
        await page.locator(".quiz-panel > [role=status]").waitFor();
        await page.reload();
        await page.getByRole("log").getByText(text, { exact: true }).waitFor();
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        step = "checking an offline scorecard and the public shell cache";
        await page.getByRole("link", { name: "Scorecard" }).click();
        await page.locator(".report-banner").waitFor();
        await page.waitForFunction(() => navigator.serviceWorker.controller &&
            sessionStorage.getItem("krikbuzz.scorecard")?.includes('"matchId":"demo"'));
        step = "Chrome PWA installability checks";
        // Chrome disables installation in the incognito contexts used for test accounts.
        const profile = await chromium.launchPersistentContext("", { channel: "chrome", headless: true });
        try {
            const installPage = await profile.newPage();
            await installPage.goto(api.url);
            await installPage.evaluate(() => navigator.serviceWorker.ready.then(() => true));
            const cdp = await profile.newCDPSession(installPage);
            const { installabilityErrors } = await cdp.send("Page.getInstallabilityErrors");
            if (installabilityErrors.length) console.error(installabilityErrors.map(e => e.errorId));
            assert.deepEqual(installabilityErrors, []);
        } finally {
            await profile.close();
        }
        step = "offline reload, recovery and logout";
        assert.equal(await page.evaluate(async () => {
            for (const key of await caches.keys()) {
                const cache = await caches.open(key);
                if ((await cache.keys()).some(r => new URL(r.url).pathname.startsWith("/api/"))) return true;
            }
            return false;
        }), false);
        await page.context().setOffline(true);
        await page.reload();
        await page.getByRole("heading", { name: "Offline scorecard" }).waitFor();
        await page.locator(".report-banner").waitFor();
        await page.context().setOffline(false);
        await page.getByRole("button", { name: "Retry connection" }).click();
        await page.locator(".score-nav .online").waitFor();
        await page.getByRole("link", { name: "Account" }).click();
        await page.getByRole("button", { name: "Log out" }).click();
        await page.waitForURL(api.url + "/login");
        assert.equal(await page.evaluate(() => sessionStorage.getItem("krikbuzz.scorecard")), null);
        step = "checking browser errors";
        if (errors.length) console.error("Browser issues", [...new Set(errors)]);
        assert.deepEqual(errors, []);
        console.log("Production browser checks passed on desktop and mobile widths.");
    } finally {
        await browser?.close();
        await api.close();
    }
}

run().catch(error => {
    // Browser traces can contain form values. Only report the failing step.
    console.error("Browser check failed while " + step + " (" + error.name + ").");
    process.exitCode = 1;
});
