import path from 'node:path';
import { defineConfig } from 'vitest/config';

/**
 * Integration tests run against a real PostgreSQL schema (`veyra_test` by default)
 * using the embedded database in `.local/postgres` when nothing is listening on
 * port 55432. Override with TEST_DATABASE_URL to point at any PostgreSQL instance.
 */
const testDatabaseUrl =
  process.env.TEST_DATABASE_URL || 'postgresql://veyra:veyra@127.0.0.1:55432/veyra?schema=veyra_test';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    globalSetup: ['./tests/global-setup.ts'],
    fileParallelism: false,
    testTimeout: 25_000,
    hookTimeout: 90_000,
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: testDatabaseUrl,
      LOCAL_DB: 'false',
      STORAGE_DRIVER: 'local',
      STORAGE_LOCAL_DIR: './.local/test-storage',
      APP_URL: 'http://localhost:4000',
      CLIENT_URL: 'http://localhost:4000',
      MAX_UPLOAD_MB: '25',
      UPLOAD_MAX_FILES: '10',
      SMTP_HOST: '',
      REDIS_URL: '',
      CLAMAV_HOST: '',
      VAPID_PUBLIC_KEY: '',
      VAPID_PRIVATE_KEY: '',
    },
  },
  resolve: {
    alias: {
      '@server': path.resolve(__dirname, 'server/src'),
    },
  },
});
