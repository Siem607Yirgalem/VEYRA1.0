"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createApp = createApp;
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const express_1 = __importDefault(require("express"));
const cookie_parser_1 = __importDefault(require("cookie-parser"));
const helmet_1 = __importDefault(require("helmet"));
const yaml_1 = __importDefault(require("yaml"));
const swagger_ui_express_1 = __importDefault(require("swagger-ui-express"));
const config_1 = require("./config");
const prisma_1 = require("./lib/prisma");
const http_1 = require("./lib/http");
const auth_1 = require("./lib/auth");
const rateLimit_1 = require("./lib/rateLimit");
const settings_1 = require("./lib/settings");
const files_1 = require("./lib/files");
const auth_2 = __importDefault(require("./routes/auth"));
const users_1 = __importDefault(require("./routes/users"));
const contacts_1 = __importDefault(require("./routes/contacts"));
const invitations_1 = __importDefault(require("./routes/invitations"));
const reports_1 = __importDefault(require("./routes/reports"));
const uploads_1 = __importDefault(require("./routes/uploads"));
const files_2 = __importDefault(require("./routes/files"));
const conversations_1 = __importDefault(require("./routes/conversations"));
const messages_1 = __importDefault(require("./routes/messages"));
const groups_1 = __importDefault(require("./routes/groups"));
const notifications_1 = __importDefault(require("./routes/notifications"));
const push_1 = __importDefault(require("./routes/push"));
const calls_1 = __importDefault(require("./routes/calls"));
const admin_1 = __importDefault(require("./routes/admin"));
function createApp() {
    const app = (0, express_1.default)();
    app.disable('x-powered-by');
    if (config_1.config.trustProxy && config_1.config.trustProxy !== '0') {
        app.set('trust proxy', /^\d+$/.test(config_1.config.trustProxy) ? Number(config_1.config.trustProxy) : config_1.config.trustProxy);
    }
    // API reference (mounted before the strict SPA CSP because Swagger UI uses inline bootstrap code).
    const openapiPath = node_path_1.default.resolve(process.cwd(), 'docs', 'openapi.yaml');
    if (node_fs_1.default.existsSync(openapiPath)) {
        const spec = yaml_1.default.parse(node_fs_1.default.readFileSync(openapiPath, 'utf8'));
        app.use('/api/docs', (0, helmet_1.default)({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false }), swagger_ui_express_1.default.serve, swagger_ui_express_1.default.setup(spec, {
            customSiteTitle: 'Veyra API Reference',
            swaggerOptions: { persistAuthorization: true, docExpansion: 'none' },
        }));
    }
    app.use((0, helmet_1.default)({
        contentSecurityPolicy: {
            directives: {
                defaultSrc: ["'self'"],
                baseUri: ["'self'"],
                fontSrc: ["'self'", 'data:'],
                formAction: ["'self'"],
                frameAncestors: ["'none'"],
                imgSrc: ["'self'", 'data:', 'blob:'],
                objectSrc: ["'none'"],
                scriptSrc: ["'self'"],
                scriptSrcAttr: ["'none'"],
                styleSrc: ["'self'", "'unsafe-inline'"],
                connectSrc: ["'self'", 'ws:', 'wss:'],
                mediaSrc: ["'self'", 'blob:'],
                workerSrc: ["'self'", 'blob:'],
                frameSrc: ["'self'", 'blob:'],
            },
        },
        crossOriginEmbedderPolicy: false,
        crossOriginResourcePolicy: { policy: 'same-origin' },
        referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    }));
    app.use(express_1.default.json({ limit: '1mb' }));
    app.use(express_1.default.urlencoded({ extended: false, limit: '100kb' }));
    app.use((0, cookie_parser_1.default)());
    app.use(auth_1.enforceOrigin);
    app.use('/api', rateLimit_1.generalLimiter);
    app.get('/api/health', async (_req, res) => {
        let database = false;
        try {
            await prisma_1.prisma.$queryRaw `SELECT 1`;
            database = true;
        }
        catch {
            database = false;
        }
        res.status(database ? 200 : 503).json({
            status: database ? 'ok' : 'degraded',
            database,
            uptimeSeconds: Math.round(process.uptime()),
            timestamp: new Date().toISOString(),
        });
    });
    app.get('/api/config', async (_req, res) => {
        const platform = await (0, settings_1.getPlatformSettings)();
        const iceServers = [
            { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
        ];
        if (config_1.config.turn.url) {
            iceServers.push({
                urls: [config_1.config.turn.url],
                username: config_1.config.turn.username || undefined,
                credential: config_1.config.turn.credential || undefined,
            });
        }
        res.json({
            appName: 'Veyra',
            tagline: 'Conversations, beautifully connected.',
            registrationEnabled: platform.registrationEnabled,
            maintenanceMode: platform.maintenanceMode,
            maintenanceMessage: platform.maintenanceMessage,
            maxUploadMb: Math.min(platform.maxUploadMb, config_1.config.maxUploadMb),
            maxTotalUploadMb: config_1.config.maxTotalUploadMb,
            maxUploadFiles: config_1.config.uploadMaxFiles,
            allowedExtensions: Object.keys(files_1.FILE_TYPES),
            fileTypes: Object.fromEntries(Object.entries(files_1.FILE_TYPES).map(([ext, info]) => [ext, { mime: info.mime, kind: info.kind }])),
            pushEnabled: (0, config_1.pushConfigured)(),
            vapidPublicKey: (0, config_1.pushConfigured)() ? config_1.config.vapid.publicKey : null,
            demoMode: config_1.config.demoMode,
            demoAccounts: config_1.config.demoMode
                ? [
                    { label: 'Maya', role: 'Member demo', email: 'maya@veyra.local', password: config_1.config.seed.demoPassword },
                    { label: 'Avery', role: 'Admin demo', email: config_1.config.seed.adminEmail, password: config_1.config.seed.adminPassword },
                ]
                : [],
            groupCallsEnabled: platform.groupCallsEnabled,
            allowGroupCreation: platform.allowGroupCreation,
            maxGroupCallParticipants: 9,
            iceServers,
        });
    });
    // Maintenance mode: read-only browsing stays up, but non-admin mutations pause.
    app.use('/api', async (req, _res, next) => {
        try {
            if (!(0, auth_1.isMutating)(req))
                return next();
            if (req.path.startsWith('/auth') || req.path.startsWith('/admin') || req.path === '/config')
                return next();
            const platform = await (0, settings_1.getPlatformSettings)();
            if (platform.maintenanceMode) {
                return next(new http_1.ApiError(503, 'MAINTENANCE', platform.maintenanceMessage));
            }
            next();
        }
        catch (err) {
            next(err);
        }
    });
    app.use('/api/auth', auth_2.default);
    app.use('/api/users', users_1.default);
    app.use('/api/contacts', contacts_1.default);
    app.use('/api/invitations', invitations_1.default);
    app.use('/api/reports', reports_1.default);
    app.use('/api/uploads', uploads_1.default);
    app.use('/api/files', files_2.default);
    app.use('/api/conversations', conversations_1.default);
    app.use('/api/messages', messages_1.default);
    app.use('/api/groups', groups_1.default);
    app.use('/api/notifications', notifications_1.default);
    app.use('/api/push', push_1.default);
    app.use('/api/calls', calls_1.default);
    app.use('/api/admin', admin_1.default);
    app.use('/api', http_1.notFoundHandler);
    // Serve the production SPA when a build exists.
    const clientDist = node_path_1.default.resolve(process.cwd(), 'dist', 'client');
    if (node_fs_1.default.existsSync(node_path_1.default.join(clientDist, 'index.html'))) {
        app.use(express_1.default.static(clientDist, {
            index: false,
            setHeaders: (res, filePath) => {
                if (filePath.includes(`${node_path_1.default.sep}assets${node_path_1.default.sep}`)) {
                    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
                }
                else {
                    res.setHeader('Cache-Control', 'no-cache');
                }
            },
        }));
        app.get('*', (req, res, next) => {
            if (req.path.startsWith('/api') || req.path.startsWith('/socket.io'))
                return next();
            res.setHeader('Cache-Control', 'no-cache');
            res.sendFile(node_path_1.default.join(clientDist, 'index.html'));
        });
    }
    else {
        app.get('/', (_req, res) => {
            res.type('text/plain').send('Veyra API is running. Start the Vite client with `npm run dev` or build with `npm run build`.');
        });
    }
    app.use(http_1.errorHandler);
    return app;
}
//# sourceMappingURL=app.js.map