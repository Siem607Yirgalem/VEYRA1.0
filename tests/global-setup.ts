import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { startLocalDatabase } from '../server/src/lib/localDb';

const DEFAULT_TEST_DB_URL = 'postgresql://veyra:veyra@127.0.0.1:55432/veyra?schema=veyra_test';

/**
 * Prepares an isolated database schema for the integration test run:
 *  1. Reuses a PostgreSQL already listening on the local port, or boots the
 *     embedded PostgreSQL in `.local/postgres`.
 *  2. Drops and re-applies every Prisma migration on the test schema.
 *  3. Clears the isolated test storage folder.
 *
 * Returns a teardown that stops the embedded database only if this setup started it.
 */
export default async function globalSetup() {
  const testUrl = process.env.TEST_DATABASE_URL || DEFAULT_TEST_DB_URL;
  process.env.DATABASE_URL = testUrl;
  process.env.NODE_ENV = 'test';

  const local = await startLocalDatabase({
    port: Number(process.env.LOCAL_PG_PORT || 55432),
    quiet: true,
  });

  try {
    execSync('npx prisma migrate reset --force --skip-seed --skip-generate --schema server/prisma/schema.prisma', {
      env: { ...process.env, DATABASE_URL: testUrl, PRISMA_HIDE_UPDATE_MESSAGE: '1' },
      stdio: 'pipe',
      shell: true,
    });
  } catch (err: any) {
    const output = [err?.stdout?.toString?.(), err?.stderr?.toString?.()].filter(Boolean).join('\n');
    await local.stop().catch(() => {});
    throw new Error(`Failed to prepare the test database (${testUrl}).\n${output || String(err)}`);
  }

  fs.rmSync(path.resolve(process.cwd(), '.local', 'test-storage'), { recursive: true, force: true });

  return async () => {
    await local.stop().catch(() => {});
  };
}
