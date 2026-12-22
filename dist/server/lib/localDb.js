"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.startLocalDatabase = startLocalDatabase;
const node_fs_1 = __importDefault(require("node:fs"));
const node_net_1 = __importDefault(require("node:net"));
const node_path_1 = __importDefault(require("node:path"));
const nativeImport = new Function('specifier', 'return import(specifier)');
let current = null;
async function startLocalDatabase(options) {
    const port = options?.port ?? Number(process.env.LOCAL_PG_PORT || 55432);
    const databaseDir = node_path_1.default.resolve(process.cwd(), '.local', 'postgres');
    const user = 'veyra';
    const password = 'veyra';
    const database = 'veyra';
    if (current && current.port === port) {
        return {
            port,
            databaseUrl: `postgresql://${user}:${password}@127.0.0.1:${port}/${database}?schema=public`,
            stop: async () => { },
        };
    }
    // If a local PostgreSQL is already listening (e.g. `npm run db:local` in another terminal), reuse it.
    const alreadyListening = await new Promise((resolve) => {
        const probe = node_net_1.default.connect({ host: '127.0.0.1', port });
        probe.setTimeout(800);
        probe.once('connect', () => {
            probe.destroy();
            resolve(true);
        });
        probe.once('timeout', () => {
            probe.destroy();
            resolve(false);
        });
        probe.once('error', () => resolve(false));
    });
    if (alreadyListening) {
        console.log(`[local-pg] Reusing PostgreSQL already listening on 127.0.0.1:${port}`);
        return {
            port,
            databaseUrl: `postgresql://${user}:${password}@127.0.0.1:${port}/${database}?schema=public`,
            stop: async () => { },
        };
    }
    const mod = await nativeImport('embedded-postgres');
    const EmbeddedPostgres = mod.default;
    const pg = new EmbeddedPostgres({
        databaseDir,
        port,
        user,
        password,
        persistent: true,
        autoRehydrateSymlinks: true,
        initdbFlags: ['--encoding=UTF8', '--locale=C'],
        onLog: options?.quiet ? () => { } : (msg) => console.log(String(msg).trimEnd()),
        onError: options?.quiet ? () => { } : (err) => console.error('[local-pg]', err),
    });
    if (!node_fs_1.default.existsSync(node_path_1.default.join(databaseDir, 'PG_VERSION'))) {
        console.log('[local-pg] Initialising PostgreSQL cluster in .local/postgres …');
        await pg.initialise();
    }
    await pg.start();
    const client = pg.getPgClient('postgres');
    await client.connect();
    try {
        const existing = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [database]);
        if (existing.rowCount === 0) {
            await client.query(`CREATE DATABASE "${database}"`);
        }
    }
    finally {
        await client.end();
    }
    current = { pg, port };
    console.log(`[local-pg] PostgreSQL ready on 127.0.0.1:${port}/${database}`);
    return {
        port,
        databaseUrl: `postgresql://${user}:${password}@127.0.0.1:${port}/${database}?schema=public`,
        stop: async () => {
            if (current?.pg === pg)
                current = null;
            await pg.stop().catch(() => { });
        },
    };
}
//# sourceMappingURL=localDb.js.map