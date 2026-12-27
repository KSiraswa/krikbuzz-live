const webpush = require("web-push");

// A subscription is a capability. Keep it in memory for this session only.
// Never allow arbitrary destinations or forward any application credentials.
const hosts = new Set(["fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com"]);
function allowedHost(hostname) {
    return hosts.has(hostname) ||
        /^[a-z0-9-]+\.notify\.windows\.com$/i.test(hostname) ||
        /^[a-z0-9-]+\.push\.apple\.com$/i.test(hostname);
}
function subscription(body) {
    if (typeof body?.endpoint !== "string" || !URL.canParse(body.endpoint)) return null;
    const url = new URL(body.endpoint);
    if (url.protocol !== "https:" || url.port || url.username || url.password || !allowedHost(url.hostname)) return null;
    const { p256dh, auth } = body.keys ?? {};
    if (typeof p256dh !== "string" || typeof auth !== "string" ||
        !/^[\w-]{87}$/.test(p256dh) || !/^[\w-]{22}$/.test(auth)) return null;
    return { endpoint: url.href, keys: { p256dh, auth } };
}

function createAlerts({ vapid, sendPush = webpush.sendNotification }) {
    const enabled = Boolean(vapid?.publicKey && vapid.privateKey && vapid.subject);
    const sessions = new Map();
    function remove(id) {
        clearTimeout(sessions.get(id)?.timer);
        sessions.delete(id);
    }
    function register(req, matchId, value, since) {
        const id = req.sessionId;
        remove(id);
        const timer = setTimeout(() => remove(id), Math.max(0, req.sessionExpiresAt - Date.now()));
        timer.unref();
        sessions.set(id, { matchId, value, since, timer });
    }
    function notify(matchId, version, { runs, wickets }) {
        for (const [id, session] of sessions) {
            if (session.matchId !== matchId || version <= session.since) continue;
            session.since = version;
            const payload = JSON.stringify({ matchId, version, runs, wickets });
            // Delivery is best effort and independent of score writes and socket broadcasts.
            Promise.resolve().then(() => {
                if (sessions.get(id) !== session) return;
                return sendPush(session.value, payload, { vapidDetails: vapid, TTL: 60, timeout: 5000 });
            }).catch(error => {
                if ([404, 410].includes(error.statusCode) && sessions.get(id) === session) remove(id);
            });
        }
    }
    return {
        register, remove, notify,
        watching: matchId => [...sessions.values()].some(s => s.matchId === matchId),
        settings: (id, matchId) => ({
            publicKey: enabled ? vapid.publicKey : null,
            active: sessions.get(id)?.matchId === matchId,
        }),
        close() { for (const id of sessions.keys()) remove(id); },
    };
}

module.exports = { createAlerts, subscription };
