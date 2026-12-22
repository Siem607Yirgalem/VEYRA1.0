import request from 'supertest';
import type { Express } from 'express';

export const TEST_PASSWORD = 'VeyraTest!2026';

let counter = 0;

export function uniqueSuffix(): string {
  counter += 1;
  return `${Date.now().toString(36)}${counter}`;
}

export interface TestIdentity {
  name: string;
  username: string;
  email: string;
  password: string;
}

export function makeIdentity(prefix: string): TestIdentity {
  const suffix = uniqueSuffix();
  const username = `${prefix}_${suffix}`.toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 30);
  return {
    name: `${prefix.charAt(0).toUpperCase()}${prefix.slice(1)} Tester`,
    username,
    email: `${username}@test.veyra.local`,
    password: TEST_PASSWORD,
  };
}

/**
 * A cookie-aware API client. Supertest's agent keeps the session cookie between
 * requests, and this wrapper automatically attaches the per-session CSRF token
 * to mutating requests once the client has registered or signed in.
 */
export class Session {
  readonly agent: ReturnType<typeof request.agent>;
  csrf = '';
  user: any = null;
  cookie = '';

  constructor(app: Express) {
    this.agent = request.agent(app);
  }

  private capture(res: request.Response) {
    const header = res.headers['set-cookie'];
    const list: string[] = Array.isArray(header) ? header : header ? [String(header)] : [];
    const sessionCookie = list.find((c) => c.startsWith('veyra_session='));
    if (sessionCookie) this.cookie = sessionCookie.split(';')[0];
    return res;
  }

  get(path: string) {
    return this.agent.get(path);
  }

  post(path: string, body?: unknown) {
    const req = this.agent.post(path);
    if (this.csrf) req.set('X-CSRF-Token', this.csrf);
    return body === undefined ? req : req.send(body as object);
  }

  patch(path: string, body?: unknown) {
    const req = this.agent.patch(path);
    if (this.csrf) req.set('X-CSRF-Token', this.csrf);
    return body === undefined ? req : req.send(body as object);
  }

  put(path: string, body?: unknown) {
    const req = this.agent.put(path);
    if (this.csrf) req.set('X-CSRF-Token', this.csrf);
    return body === undefined ? req : req.send(body as object);
  }

  delete(path: string) {
    const req = this.agent.delete(path);
    if (this.csrf) req.set('X-CSRF-Token', this.csrf);
    return req;
  }

  async register(identity: TestIdentity, inviteCode?: string) {
    const payload = inviteCode ? { ...identity, inviteCode } : identity;
    const res = this.capture(await this.agent.post('/api/auth/register').send(payload));
    if (res.status !== 201) {
      throw new Error(`register failed (${res.status}): ${JSON.stringify(res.body)}`);
    }
    this.csrf = res.body.csrfToken;
    this.user = res.body.user;
    return res;
  }

  async login(email: string, password: string) {
    const res = this.capture(await this.agent.post('/api/auth/login').send({ email, password }));
    if (res.status !== 200) {
      throw new Error(`login failed (${res.status}): ${JSON.stringify(res.body)}`);
    }
    this.csrf = res.body.csrfToken;
    this.user = res.body.user;
    return res;
  }
}

export async function registerUser(app: Express, prefix: string, inviteCode?: string) {
  const identity = makeIdentity(prefix);
  const session = new Session(app);
  const registerRes = await session.register(identity, inviteCode);
  return { identity, session, registerRes };
}

/** Sends a friend request from `from` to `to` and accepts it, leaving both as contacts. */
export async function connectUsers(from: Session, to: Session) {
  const send = await from.post('/api/contacts/requests', { userId: to.user.id });
  if (send.status === 200) return; // auto-accepted (reverse request existed)
  if (send.status !== 201) {
    throw new Error(`friend request failed (${send.status}): ${JSON.stringify(send.body)}`);
  }
  const accept = await to.post(`/api/contacts/requests/${send.body.request.id}/accept`);
  if (accept.status !== 200) {
    throw new Error(`friend request accept failed (${accept.status}): ${JSON.stringify(accept.body)}`);
  }
}

export function tokenFromUrl(url: string | undefined, key = 'token'): string {
  if (!url) throw new Error('Expected a development URL in the response, but none was returned.');
  const parsed = new URL(url);
  const value = parsed.searchParams.get(key);
  if (!value) throw new Error(`No "${key}" parameter found in ${url}`);
  return value;
}
