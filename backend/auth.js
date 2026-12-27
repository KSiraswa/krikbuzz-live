const { randomUUID, randomBytes } = require("node:crypto");
const { Router } = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { rateLimit } = require("express-rate-limit");
const isEmail = require("validator/lib/isEmail");
const { Role } = require("@prisma/client");

const publicFields = { id: true, name: true, email: true, role: true, createdAt: true };
const issuer = "krikbuzz-live";
const audience = "krikbuzz-api";
const lifetime = 60 * 60;
const cost = 12;

function validate(signup) {
    return (req, res, next) => {
        const { email, password, name } = req.body ?? {};
        const invalid = (error) => res.status(400).json({ error });
        if (typeof email !== "string" || !isEmail(email.trim(), { allow_utf8_local_part: false })) {
            return invalid("Enter a valid email address.");
        }
        if (typeof password !== "string" || !password.trim() || !password.isWellFormed() ||
            bcrypt.truncates(password)) {
            return invalid("Provide a password of at most 72 UTF-8 bytes.");
        }
        if (signup && [...password].length < 8) {
            return invalid("Use at least 8 characters for your password.");
        }
        if (signup && (typeof name !== "string" || !name.trim() || name.trim().length > 80 ||
            !name.isWellFormed() || /[\p{Cc}]/u.test(name))) {
            return invalid("Enter a name of 1 to 80 characters.");
        }
        req.credentials = { email: email.trim().toLowerCase(), password };
        if (signup) req.credentials.name = name.trim();
        next();
    };
}

function allowRoles(...roles) {
    return (req, res, next) => {
        if (!roles.includes(req.user.role)) {
            return res.status(403).json({ error: "You do not have access to this page." });
        }
        next();
    };
}

function createAuth({ prisma, secret }) {
    if (typeof secret !== "string" || secret.trim().length < 32) {
        throw new Error("Set a strong JWT_SECRET in backend/.env before starting Express.");
    }

    const router = Router();
    const limits = {
        windowMs: 15 * 60 * 1000,
        standardHeaders: "draft-8",
        legacyHeaders: false,
        message: { error: "Too many attempts. Please try again later." },
    };
    const signups = rateLimit({ ...limits, limit: 20 });
    const logins = rateLimit({ ...limits, limit: 20, skipSuccessfulRequests: true });
    // Unknown accounts still perform a bcrypt comparison.
    const dummyHash = bcrypt.hash(randomBytes(32).toString("hex"), cost);

    function newSession() {
        return { id: randomUUID(), expiresAt: new Date(Date.now() + lifetime * 1000) };
    }

    function issue(user, session) {
        const exp = Math.floor(session.expiresAt.getTime() / 1000);
        const token = jwt.sign({ exp, iat: exp - lifetime }, secret, {
            algorithm: "HS256", issuer, audience, subject: user.id, jwtid: session.id,
        });
        return { token, user };
    }

    async function verifySession(token) {
        if (typeof token !== "string" || !token) return null;
        let claims;
        try {
            claims = jwt.verify(token, secret, { algorithms: ["HS256"], issuer, audience });
        } catch {
            return null;
        }
        if (!Number.isInteger(claims.exp) || !claims.sub || !claims.jti) return null;

        // Session state and current permissions always come from PostgreSQL.
        const session = await prisma.authSession.findUnique({
            where: { id: claims.jti },
            select: { user: { select: publicFields }, revokedAt: true, expiresAt: true },
        });
        if (!session || session.revokedAt || session.expiresAt <= new Date() ||
            session.user.id !== claims.sub) return null;
        return { user: session.user, sessionId: claims.jti, expiresAt: claims.exp * 1000 };
    }

    async function authenticate(req, res, next) {
        const token = /^Bearer ([^\s]+)$/i.exec(req.get("Authorization") || "")?.[1];
        const session = await verifySession(token);
        if (!session) return res.set("WWW-Authenticate", "Bearer")
            .status(401).json({ error: "Please log in again." });
        req.user = session.user;
        req.sessionId = session.sessionId;
        req.sessionExpiresAt = session.expiresAt;
        next();
    }

    router.post("/signup", signups, validate(true), async (req, res) => {
        const { email, name, password } = req.credentials;
        const passwordHash = await bcrypt.hash(password, cost);
        const session = newSession();
        try {
            // A nested write creates the account and first session atomically.
            const user = await prisma.user.create({
                data: { email, name, passwordHash, role: Role.FAN, sessions: { create: session } },
                select: publicFields,
            });
            res.status(201).json(issue(user, session));
        } catch (error) {
            if (error.code === "P2002") {
                return res.status(409).json({ error: "That email is already registered." });
            }
            throw error;
        }
    });

    router.post("/login", logins, validate(false), async (req, res) => {
        const { email, password } = req.credentials;
        const account = await prisma.user.findUnique({
            where: { email }, select: { ...publicFields, passwordHash: true },
        });
        const valid = await bcrypt.compare(password, account?.passwordHash ?? await dummyHash);
        if (!account || !valid) {
            return res.status(401).json({ error: "Incorrect email or password." });
        }
        const { passwordHash, ...user } = account;
        const session = newSession();
        await prisma.authSession.create({ data: { ...session, userId: user.id } });
        res.json(issue(user, session));
    });

    router.get("/me", authenticate, allowRoles(Role.FAN, Role.ADMIN), (req, res) => {
        res.json({ user: req.user });
    });
    router.get("/admin", authenticate, allowRoles(Role.ADMIN), (req, res) => {
        res.json({ user: req.user });
    });
    router.post("/logout", authenticate, async (req, res) => {
        await prisma.authSession.update({
            where: { id: req.sessionId }, data: { revokedAt: new Date() },
        });
        req.app.locals.live?.revoke(req.sessionId);
        res.sendStatus(204);
    });
    return { router, authenticate, verifySession };
}

module.exports = { createAuth, allowRoles };
