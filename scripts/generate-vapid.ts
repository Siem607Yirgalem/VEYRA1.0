/**
 * Generates a VAPID key pair for Web Push notifications.
 *
 * Usage:
 *   npm run generate:vapid            # print keys
 *   npm run generate:vapid -- --write # also write them into .env
 */
import fs from 'node:fs';
import path from 'node:path';
import webpush from 'web-push';

const keys = webpush.generateVAPIDKeys();
const entries: Record<string, string> = {
  VAPID_PUBLIC_KEY: keys.publicKey,
  VAPID_PRIVATE_KEY: keys.privateKey,
};

const shouldWrite = process.argv.includes('--write');
const envPath = path.resolve(process.cwd(), '.env');

if (shouldWrite) {
  let content = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '';
  for (const [key, value] of Object.entries(entries)) {
    const line = `${key}=${value}`;
    const pattern = new RegExp(`^${key}=.*$`, 'm');
    if (pattern.test(content)) content = content.replace(pattern, line);
    else content += `${content.endsWith('\n') || content === '' ? '' : '\n'}${line}\n`;
  }
  fs.writeFileSync(envPath, content, 'utf8');
  console.log(`\nVAPID keys written to ${envPath}`);
  console.log('Restart the server to enable Web Push, then allow notifications in Settings → Notifications.\n');
} else {
  console.log('\nAdd these lines to your .env file (or run `npm run generate:vapid -- --write`):\n');
  console.log(`VAPID_PUBLIC_KEY=${keys.publicKey}`);
  console.log(`VAPID_PRIVATE_KEY=${keys.privateKey}`);
  console.log('VAPID_SUBJECT=mailto:admin@your-domain.com');
  console.log('\nKeep the private key secret. Rotating the keys invalidates existing push subscriptions.\n');
}
