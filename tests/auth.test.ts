import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import { createApp } from '../server/src/app';
import { prisma } from '../server/src/lib/prisma';
import { Session, makeIdentity, registerUser, tokenFromUrl, TEST_PASSWORD } from './helpers';

let app: Express;

beforeAll(() => {
  app = createApp();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('Public configuration', () => {
  it('exposes app configuration and hides demo accounts in test mode', async () => {
    const res = await new Session(app).get('/api/config');
    expect(res.status).toBe(200);
    expect(res.body.appName).toBe('Veyra');
    expect(res.body.registrationEnabled).toBe(true);
    expect(res.body.maintenanceMode).toBe(false);
    expect(res.body.demoMode).toBe(false);
    expect(res.body.demoAccounts).toEqual([]);
    expect(res.body.allowedExtensions).toEqual(expect.arrayContaining(['jpg', 'png', 'mp4', 'pdf', 'docx', 'zip']));
    expect(res.body.maxUploadMb).toBeGreaterThan(0);
  });

  it('reports API health', async () => {
    const res = await new Session(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.database).toBe(true);
  });

  it('returns a structured 404 for unknown API routes', async () => {
    const res = await new Session(app).get('/api/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
});

describe('Registration and validation', () => {
  it('registers a new account, sets a session cookie and returns a verification link in development', async () => {
    const identity = makeIdentity('signup');
    const session = new Session(app);
    const res = await session.register(identity);
    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({
      username: identity.username,
      email: identity.email,
      role: 'USER',
      emailVerified: false,
    });
    expect(res.body.user.passwordHash).toBeUndefined();
    expect(res.body.csrfToken).toEqual(expect.any(String));
    expect(res.body.devVerificationUrl).toContain('/verify-email?token=');
    expect(session.cookie).toMatch(/^veyra_session=/);
  });

  it('rejects weak passwords, invalid usernames and malformed emails', async () => {
    const base = makeIdentity('weak');
    const session = new Session(app);

    const short = await session.agent.post('/api/auth/register').send({ ...base, password: 'short1' });
    expect(short.status).toBe(422);
    expect(short.body.error.code).toBe('VALIDATION_ERROR');

    const lettersOnly = await session.agent.post('/api/auth/register').send({ ...base, password: 'onlyletterspassword' });
    expect(lettersOnly.status).toBe(422);

    const badUsername = await session.agent.post('/api/auth/register').send({ ...base, username: 'Not Valid!' });
    expect(badUsername.status).toBe(422);

    const badEmail = await session.agent.post('/api/auth/register').send({ ...base, email: 'not-an-email' });
    expect(badEmail.status).toBe(422);
  });

  it('prevents duplicate emails and usernames', async () => {
    const { identity } = await registerUser(app, 'dupe');
    const other = new Session(app);

    const sameEmail = await other.agent.post('/api/auth/register').send({ ...makeIdentity('other'), email: identity.email });
    expect(sameEmail.status).toBe(409);
    expect(sameEmail.body.error.code).toBe('EMAIL_TAKEN');

    const sameUsername = await other.agent.post('/api/auth/register').send({ ...makeIdentity('other2'), username: identity.username });
    expect(sameUsername.status).toBe(409);
    expect(sameUsername.body.error.code).toBe('USERNAME_TAKEN');
  });
});

describe('Session, CSRF and origin protection', () => {
  it('returns the signed-in profile with a fresh CSRF token', async () => {
    const { identity, session } = await registerUser(app, 'me');
    const res = await session.get('/api/auth/me');
    expect(res.status).toBe(200);
    expect(res.body.user.username).toBe(identity.username);
    expect(res.body.csrfToken).toEqual(expect.any(String));
    expect(res.body.sessionId).toEqual(expect.any(String));
    expect(res.body.user.settings).toMatchObject({ whoCanMessage: 'CONTACTS', readReceipts: true });
  });

  it('rejects unauthenticated access to protected routes', async () => {
    const res = await new Session(app).get('/api/auth/me');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('requires the per-session CSRF token for mutations', async () => {
    const { session } = await registerUser(app, 'csrf');

    const withoutToken = await session.agent.patch('/api/users/me/settings').send({ notificationSound: false });
    expect(withoutToken.status).toBe(403);
    expect(withoutToken.body.error.code).toBe('CSRF_INVALID');

    const wrongToken = await session.agent
      .patch('/api/users/me/settings')
      .set('X-CSRF-Token', 'not-the-token')
      .send({ notificationSound: false });
    expect(wrongToken.status).toBe(403);

    const withToken = await session.patch('/api/users/me/settings', { notificationSound: false });
    expect(withToken.status).toBe(200);
    expect(withToken.body.settings.notificationSound).toBe(false);
  });

  it('blocks mutating requests from untrusted browser origins', async () => {
    const { session } = await registerUser(app, 'origin');
    const res = await session.patch('/api/users/me/settings', { notificationSound: true }).set('Origin', 'https://evil.example');
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('ORIGIN_NOT_ALLOWED');
  });

  it('updates profile details and validates usernames', async () => {
    const { session } = await registerUser(app, 'profile');
    const updated = await session.patch('/api/users/me', { name: 'Updated Name', bio: 'Hello from the test suite' });
    expect(updated.status).toBe(200);
    expect(updated.body.user.name).toBe('Updated Name');
    expect(updated.body.user.bio).toBe('Hello from the test suite');

    const taken = await session.patch('/api/users/me', { username: 'a' });
    expect(taken.status).toBe(422);
  });
});

describe('Email verification and password reset', () => {
  it('verifies an email address once and rejects token reuse', async () => {
    const { session, registerRes } = await registerUser(app, 'verify');
    const token = tokenFromUrl(registerRes.body.devVerificationUrl);

    const ok = await session.post('/api/auth/verify-email', { token });
    expect(ok.status).toBe(200);
    expect(ok.body.ok).toBe(true);

    const reuse = await session.post('/api/auth/verify-email', { token });
    expect(reuse.status).toBe(400);
    expect(reuse.body.error.code).toBe('INVALID_TOKEN');

    const me = await session.get('/api/auth/me');
    expect(me.body.user.emailVerified).toBe(true);

    const resend = await new Session(app).post('/api/auth/resend-verification', { email: session.user.email });
    expect(resend.status).toBe(200);
    expect(resend.body.devVerificationUrl).toBeUndefined();
  });

  it('resets a password, revokes existing sessions and accepts the new password', async () => {
    const { identity, session } = await registerUser(app, 'reset');
    const anon = new Session(app);

    const forgot = await anon.post('/api/auth/forgot-password', { email: identity.email });
    expect(forgot.status).toBe(200);
    const token = tokenFromUrl(forgot.body.devResetUrl);

    const newPassword = 'BrandNewPass!2027';
    const reset = await anon.post('/api/auth/reset-password', { token, password: newPassword });
    expect(reset.status).toBe(200);

    const reused = await anon.post('/api/auth/reset-password', { token, password: 'AnotherPass!2028' });
    expect(reused.status).toBe(400);
    expect(reused.body.error.code).toBe('INVALID_TOKEN');

    // The original session was revoked by the reset.
    const me = await session.get('/api/auth/me');
    expect(me.status).toBe(401);

    const oldLogin = await new Session(app).agent
      .post('/api/auth/login')
      .send({ email: identity.email, password: identity.password });
    expect(oldLogin.status).toBe(401);
    expect(oldLogin.body.error.code).toBe('INVALID_CREDENTIALS');

    const fresh = new Session(app);
    const login = await fresh.login(identity.email, newPassword);
    expect(login.status).toBe(200);
    expect(login.body.user.email).toBe(identity.email);
  });

  it('does not reveal whether an email exists on forgot-password', async () => {
    const res = await new Session(app).post('/api/auth/forgot-password', { email: 'nobody-here@test.veyra.local' });
    expect(res.status).toBe(200);
    expect(res.body.devResetUrl).toBeUndefined();
  });
});

describe('Login throttling and session management', () => {
  it('locks an email after five failed sign-in attempts', async () => {
    const { identity } = await registerUser(app, 'throttle');
    const attacker = new Session(app);
    for (let i = 0; i < 5; i += 1) {
      const res = await attacker.agent.post('/api/auth/login').send({ email: identity.email, password: 'WrongPassword!1' });
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
    }
    const blocked = await attacker.agent.post('/api/auth/login').send({ email: identity.email, password: identity.password });
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('TOO_MANY_ATTEMPTS');
  });

  it('lists and revokes sessions across devices', async () => {
    const { identity, session } = await registerUser(app, 'sessions');
    const second = new Session(app);
    await second.login(identity.email, TEST_PASSWORD);
    const secondMe = await second.get('/api/auth/me');
    const secondSessionId = secondMe.body.sessionId;

    const list = await session.get('/api/users/me/sessions');
    expect(list.status).toBe(200);
    const ids = list.body.sessions.map((s: any) => s.id);
    expect(ids).toContain(secondSessionId);
    expect(list.body.sessions.filter((s: any) => s.isCurrent)).toHaveLength(1);

    const revoke = await session.delete(`/api/users/me/sessions/${secondSessionId}`);
    expect(revoke.status).toBe(200);
    expect(revoke.body.current).toBe(false);

    const afterRevoke = await second.get('/api/auth/me');
    expect(afterRevoke.status).toBe(401);
  });

  it('changes a password from settings and keeps the current session alive', async () => {
    const { identity, session } = await registerUser(app, 'chpw');
    const wrong = await session.post('/api/users/me/password', { currentPassword: 'NotMyPassword!1', newPassword: 'NewSecurePass!2027' });
    expect(wrong.status).toBe(400);
    expect(wrong.body.error.code).toBe('INVALID_PASSWORD');

    const ok = await session.post('/api/users/me/password', { currentPassword: identity.password, newPassword: 'NewSecurePass!2027' });
    expect(ok.status).toBe(200);

    const me = await session.get('/api/auth/me');
    expect(me.status).toBe(200);

    const relogin = new Session(app);
    await relogin.login(identity.email, 'NewSecurePass!2027');
    expect(relogin.user.email).toBe(identity.email);
  });

  it('signs out and invalidates the session', async () => {
    const { session } = await registerUser(app, 'logout');
    const out = await session.post('/api/auth/logout');
    expect(out.status).toBe(200);
    const me = await session.get('/api/auth/me');
    expect(me.status).toBe(401);
  });
});
