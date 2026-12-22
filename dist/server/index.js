"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const node_http_1 = __importDefault(require("node:http"));
const config_1 = require("./config");
const localDb_1 = require("./lib/localDb");
async function main() {
    let localDb = null;
    if (config_1.config.localDb) {
        localDb = await (0, localDb_1.startLocalDatabase)({ port: config_1.config.localPgPort });
        if (!process.env.DATABASE_URL)
            process.env.DATABASE_URL = localDb.databaseUrl;
    }
    if (!process.env.DATABASE_URL) {
        throw new Error('DATABASE_URL is not set. Copy .env.example to .env or provide a PostgreSQL connection string.');
    }
    // Import after environment/local database setup so Prisma sees the final DATABASE_URL.
    const { createApp } = await Promise.resolve().then(() => __importStar(require('./app')));
    const { setupSocket } = await Promise.resolve().then(() => __importStar(require('./socket')));
    const { prisma } = await Promise.resolve().then(() => __importStar(require('./lib/prisma')));
    const { deleteFileAsset } = await Promise.resolve().then(() => __importStar(require('./lib/files')));
    const app = createApp();
    const server = node_http_1.default.createServer(app);
    const io = await setupSocket(server);
    const cleanup = async () => {
        try {
            const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
            const orphans = await prisma.fileAsset.findMany({
                where: { purpose: 'ATTACHMENT', createdAt: { lt: cutoff }, attachments: { none: {} } },
                select: { id: true },
                take: 100,
            });
            for (const orphan of orphans)
                await deleteFileAsset(orphan.id).catch(() => { });
            await prisma.session.deleteMany({ where: { expiresAt: { lt: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) } } });
            await prisma.emailToken.deleteMany({ where: { expiresAt: { lt: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) } } });
            await prisma.loginAttempt.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 24 * 60 * 60 * 1000) } } });
        }
        catch (err) {
            console.error('[cleanup] failed:', err);
        }
    };
    server.listen(config_1.config.port, () => {
        console.log(`\n  Veyra server listening on http://localhost:${config_1.config.port}`);
        console.log(`  Environment: ${config_1.config.env} · Storage: ${config_1.config.storage.driver} · Mail: ${config_1.config.smtp.host ? 'SMTP' : 'outbox (dev)'}\n`);
        void cleanup();
        const timer = setInterval(() => void cleanup(), 6 * 60 * 60 * 1000);
        timer.unref?.();
    });
    server.on('error', (err) => {
        console.error('[server] failed to start:', err);
        process.exit(1);
    });
    let shuttingDown = false;
    const shutdown = async (signal) => {
        if (shuttingDown)
            return;
        shuttingDown = true;
        console.log(`\n[server] ${signal} received, shutting down…`);
        io.close();
        server.close(async () => {
            await prisma.$disconnect().catch(() => { });
            if (localDb)
                await localDb.stop().catch(() => { });
            process.exit(0);
        });
        setTimeout(() => process.exit(0), 5000).unref();
    };
    process.on('SIGINT', () => void shutdown('SIGINT'));
    process.on('SIGTERM', () => void shutdown('SIGTERM'));
}
main().catch((err) => {
    console.error('Fatal startup error:', err);
    process.exit(1);
});
//# sourceMappingURL=index.js.map