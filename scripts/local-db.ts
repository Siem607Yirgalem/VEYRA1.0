import 'dotenv/config';
import { startLocalDatabase } from '../server/src/lib/localDb';

async function main() {
  const port = Number(process.env.LOCAL_PG_PORT || 55432);
  console.log('Starting Veyra local PostgreSQL (press Ctrl+C to stop)…');
  await startLocalDatabase({ port });

  const shutdown = async () => {
    console.log('\nStopping local PostgreSQL…');
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  // Keep the Node process (and therefore the PostgreSQL child) alive.
  setInterval(() => {}, 1 << 30);
}

main().catch((err) => {
  console.error('Failed to start local PostgreSQL:', err);
  process.exit(1);
});
