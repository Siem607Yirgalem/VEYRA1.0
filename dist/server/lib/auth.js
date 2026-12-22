"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.requireAuth = void 0;
exports.hashPassword = hashPassword;
exports.verifyPassword = verifyPassword;
exports.randomToken = randomToken;
exports.sha256 = sha256;
exports.isMutating = isMutating;
exports.setSessionCookie = setSessionCookie;
exports.clearSessionCookie = clearSessionCookie;
exports.createSession = createSession;
exports.findSessionByToken = findSessionByToken;
exports.enforceOrigin = enforceOrigin;
exports.requireRole = requireRole;
exports.checkLoginThrottle = checkLoginThrottle;
exports.recordLoginAttempt = recordLoginAttempt;
const node_crypto_1 = __importDefault(require("node:crypto"));
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const config_1 = require("../config");
const prisma_1 = require("./prisma");
const http_1 = require("./http");
const BCRYPT_ROUNDS = config_1.config.isTest ? 10 : 12;
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_EMAIL_FAILURES = 5;
const MAX_IP_FAILURES = 25;
function hashPassword(password) {
    return bcryptjs_1.default.hash(password, BCRYPT_ROUNDS);
}
function verifyPassword(password, hash) {
    return bcryptjs_1.default.compare(password, hash);
}
function randomToken(bytes = 32) {
    return node_crypto_1.default.randomBytes(bytes).toString('base64url');
}
function sha256(value) {
    return node_crypto_1.default.createHash('sha256').update(value).digest('hex');
}
function isMutating(req) {
    return MUTATING_METHODS.has(req.method.toUpperCase());
}
function setSessionCookie(res, token, expiresAt) {
    res.cookie(config_1.config.sessionCookieName, token, {
        httpOnly: true,
        sameSite: 'lax',
        secure: config_1.config.cookieSecure,
        path: '/',
        expires: expiresAt,
    });
}
function clearSessionCookie(res) {
    res.clearCookie(config_1.config.sessionCookieName, {
        httpOnly: true,
        sameSite: 'lax',
        secure: config_1.config.cookieSecure,
        path: '/',
    });
}
async function createSession(userId, req, res) {
    const token = randomToken(32);
    const csrfToken = randomToken(24);
    const expiresAt = new Date(Date.now() + config_1.config.sessionTtlDays * 24 * 60 * 60 * 1000);
    const session = await prisma_1.prisma.session.create({
        data: {
            userId,
            tokenHash: sha256(token),
            csrfToken,
            expiresAt,
            ipAddress: (0, http_1.getClientIp)(req),
            userAgent: (0, http_1.getUserAgent)(req),
        },
    });
    setSessionCookie(res, token, expiresAt);
    return { session, csrfToken };
}
async function findSessionByToken(token) {
    if (!token)
        return null;
    return prisma_1.prisma.session.findUnique({
        where: { tokenHash: sha256(token) },
        include: { user: { include: { settings: true } } },
    });
}
/**
 * Origin check for browser requests. Combined with the per-session CSRF header,
 * this blocks cross-site request forgery while keeping the API friendly to
 * non-browser clients and tests that send no Origin header.
 */
function enforceOrigin(req, _res, next) {
    if (!isMutating(req))
        return next();
    const origin = req.get('origin');
    if (!origin)
        return next();
    try {
        const url = new URL(origin);
        const host = req.get('host');
        if (config_1.allowedOrigins.has(origin) || (host && url.host === host))
            return next();
    }
    catch {
        // fall through
    }
    next(new http_1.ApiError(403, 'ORIGIN_NOT_ALLOWED', 'This request came from an untrusted origin.'));
}
exports.requireAuth = (0, http_1.asyncHandler)(async (req, _res, next) => {
    const token = req.cookies?.[config_1.config.sessionCookieName];
    if (!token)
        throw new http_1.ApiError(401, 'UNAUTHENTICATED', 'Please sign in to continue.');
    const session = await findSessionByToken(token);
    if (!session || session.revokedAt || session.expiresAt.getTime() <= Date.now()) {
        throw new http_1.ApiError(401, 'SESSION_EXPIRED', 'Your session has expired. Please sign in again.');
    }
    if (session.user.status === 'SUSPENDED') {
        throw new http_1.ApiError(403, 'ACCOUNT_SUSPENDED', 'This account has been suspended. Contact support for help.');
    }
    if (session.user.status === 'DEACTIVATED') {
        throw new http_1.ApiError(403, 'ACCOUNT_DEACTIVATED', 'This account has been deactivated.');
    }
    if (isMutating(req)) {
        const header = req.get('x-csrf-token') || '';
        const expected = session.csrfToken;
        const valid = header.length === expected.length &&
            node_crypto_1.default.timingSafeEqual(Buffer.from(header), Buffer.from(expected));
        if (!valid)
            throw new http_1.ApiError(403, 'CSRF_INVALID', 'Security token mismatch. Refresh the page and try again.');
    }
    const { user, ...rest } = session;
    const { settings, ...plainUser } = user;
    req.user = plainUser;
    req.authSettings = settings;
    req.authSession = rest;
    // Sliding activity timestamp, throttled to avoid a write per request.
    if (Date.now() - session.lastActiveAt.getTime() > 5 * 60 * 1000) {
        prisma_1.prisma.session
            .update({ where: { id: session.id }, data: { lastActiveAt: new Date() } })
            .catch(() => { });
    }
    next();
});
function requireRole(...roles) {
    return (req, _res, next) => {
        if (!req.user)
            return next(new http_1.ApiError(401, 'UNAUTHENTICATED', 'Please sign in to continue.'));
        if (!roles.includes(req.user.role)) {
            return next(new http_1.ApiError(403, 'FORBIDDEN', 'You do not have permission to perform this action.'));
        }
        next();
    };
}
async function checkLoginThrottle(email, ipAddress) {
    const since = new Date(Date.now() - LOGIN_WINDOW_MS);
    const [emailFails, ipFails, latestEmailFail] = await Promise.all([
        prisma_1.prisma.loginAttempt.count({ where: { email, success: false, createdAt: { gte: since } } }),
        prisma_1.prisma.loginAttempt.count({ where: { ipAddress, success: false, createdAt: { gte: since } } }),
        prisma_1.prisma.loginAttempt.findFirst({
            where: { email, success: false, createdAt: { gte: since } },
            orderBy: { createdAt: 'desc' },
            select: { createdAt: true },
        }),
    ]);
    if (emailFails >= MAX_EMAIL_FAILURES || ipFails >= MAX_IP_FAILURES) {
        const retryAt = (latestEmailFail?.createdAt.getTime() ?? Date.now()) + LOGIN_WINDOW_MS;
        const retryAfter = Math.max(30, Math.ceil((retryAt - Date.now()) / 1000));
        throw new http_1.ApiError(429, 'TOO_MANY_ATTEMPTS', 'Too many failed sign-in attempts. Please wait a few minutes and try again.', { retryAfter });
    }
}
async function recordLoginAttempt(email, ipAddress, success) {
    await prisma_1.prisma.loginAttempt.create({ data: { email, ipAddress, success } }).catch(() => { });
}
//# sourceMappingURL=auth.js.map