"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.allowedOrigins = exports.config = void 0;
exports.mailConfigured = mailConfigured;
exports.pushConfigured = pushConfigured;
const dotenv_1 = __importDefault(require("dotenv"));
const node_path_1 = __importDefault(require("node:path"));
dotenv_1.default.config();
function bool(value, fallback = false) {
    if (value === undefined || value === '')
        return fallback;
    return ['1', 'true', 'yes', 'on'].includes(value.toLowerCase());
}
function int(value, fallback) {
    const parsed = Number.parseInt(value ?? '', 10);
    return Number.isFinite(parsed) ? parsed : fallback;
}
const env = process.env.NODE_ENV || 'development';
const isProd = env === 'production';
const appUrl = (process.env.APP_URL || (isProd ? 'http://localhost:4000' : 'http://localhost:5173')).replace(/\/$/, '');
const clientUrl = (process.env.CLIENT_URL || appUrl).replace(/\/$/, '');
exports.config = {
    env,
    isProd,
    isTest: env === 'test',
    demoMode: !isProd && env !== 'test',
    port: int(process.env.PORT, 4000),
    appUrl,
    clientUrl,
    databaseUrl: process.env.DATABASE_URL || '',
    localDb: bool(process.env.LOCAL_DB, false),
    localPgPort: int(process.env.LOCAL_PG_PORT, 55432),
    trustProxy: process.env.TRUST_PROXY || '0',
    sessionCookieName: process.env.SESSION_COOKIE_NAME || 'veyra_session',
    sessionTtlDays: int(process.env.SESSION_TTL_DAYS, 30),
    cookieSecure: bool(process.env.COOKIE_SECURE, isProd),
    maxUploadMb: int(process.env.MAX_UPLOAD_MB, 50),
    maxTotalUploadMb: int(process.env.MAX_TOTAL_UPLOAD_MB, 100),
    uploadMaxFiles: int(process.env.UPLOAD_MAX_FILES, 10),
    storage: {
        driver: (process.env.STORAGE_DRIVER || 'local').toLowerCase(),
        localDir: node_path_1.default.resolve(process.cwd(), process.env.STORAGE_LOCAL_DIR || './server/storage'),
        s3: {
            endpoint: process.env.S3_ENDPOINT || undefined,
            region: process.env.S3_REGION || 'auto',
            bucket: process.env.S3_BUCKET || '',
            accessKeyId: process.env.S3_ACCESS_KEY_ID || '',
            secretAccessKey: process.env.S3_SECRET_ACCESS_KEY || '',
            forcePathStyle: bool(process.env.S3_FORCE_PATH_STYLE, false),
        },
    },
    smtp: {
        host: process.env.SMTP_HOST || '',
        port: int(process.env.SMTP_PORT, 587),
        secure: bool(process.env.SMTP_SECURE, false),
        user: process.env.SMTP_USER || '',
        pass: process.env.SMTP_PASS || '',
        from: process.env.SMTP_FROM || 'Veyra <no-reply@veyra.local>',
    },
    vapid: {
        publicKey: process.env.VAPID_PUBLIC_KEY || '',
        privateKey: process.env.VAPID_PRIVATE_KEY || '',
        subject: process.env.VAPID_SUBJECT || 'mailto:admin@veyra.local',
    },
    redisUrl: process.env.REDIS_URL || '',
    clamav: {
        host: process.env.CLAMAV_HOST || '',
        port: int(process.env.CLAMAV_PORT, 3310),
    },
    turn: {
        url: process.env.TURN_URL || '',
        username: process.env.TURN_USERNAME || '',
        credential: process.env.TURN_CREDENTIAL || '',
    },
    seed: {
        adminEmail: (process.env.SEED_ADMIN_EMAIL || 'admin@veyra.local').toLowerCase(),
        adminPassword: process.env.SEED_ADMIN_PASSWORD || 'VeyraAdmin!2026',
        demoPassword: process.env.SEED_DEMO_PASSWORD || 'VeyraDemo!2026',
    },
};
// Additional origins allowed to call the API / open Socket.IO connections,
// comma-separated (e.g. a Vercel preview URL or a custom frontend domain).
const extraOrigins = (process.env.EXTRA_ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim().replace(/\/$/, ''))
    .filter(Boolean);
exports.allowedOrigins = new Set([
    appUrl,
    clientUrl,
    ...extraOrigins,
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'http://localhost:4000',
    'http://127.0.0.1:4000',
].filter(Boolean));
function mailConfigured() {
    return Boolean(exports.config.smtp.host);
}
function pushConfigured() {
    return Boolean(exports.config.vapid.publicKey && exports.config.vapid.privateKey);
}
//# sourceMappingURL=config.js.map