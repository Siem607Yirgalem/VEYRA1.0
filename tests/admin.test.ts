import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import { createApp } from '../server/src/app';
import { prisma } from '../server/src/lib/prisma';
import { Session, connectUsers, registerUser, TEST_PASSWORD, type TestIdentity } from './helpers';

let app: Express;
let admin: Session;
let member: Session;
let memberIdentity: TestIdentity;
let other: Session;
let otherIdentity: TestIdentity;
let directId = '';
let reportId = '';

beforeAll(async () => {
  app = createApp();
  admin = (await registerUser(app, 'boss')).session;
  // Promote the first account directly in the database — there is no admin yet to do it via the API.
  await prisma.user.update({
    where: { id: admin.user.id },
    data: { role: 'ADMIN', emailVerifiedAt: new Date() },
  });

  const memberReg = await registerUser(app, 'member');
  member = memberReg.session;
  memberIdentity = memberReg.identity;

  const otherReg = await registerUser(app, 'other');
  other = otherReg.session;
  otherIdentity = otherReg.identity;

  await connectUsers(member, other);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('Admin access control', () => {
  it('rejects anonymous visitors and regular members', async () => {
    const anonymous = await new Session(app).get('/api/admin/stats');
    expect(anonymous.status).toBe(401);

    const asMember = await member.get('/api/admin/stats');
    expect(asMember.status).toBe(403);
    expect(asMember.body.error.code).toBe('FORBIDDEN');

    const usersAsMember = await member.get('/api/admin/users');
    expect(usersAsMember.status).toBe(403);

    const settingsAsMember = await member.patch('/api/admin/settings', { allowGroupCreation: false });
    expect(settingsAsMember.status).toBe(403);
  });
});

describe('Dashboard statistics and health', () => {
  it('returns platform statistics, a seven-day activity series and service health', async () => {
    const res = await admin.get('/api/admin/stats');
    expect(res.status).toBe(200);

    const { stats, health, series } = res.body;
    expect(stats.users.total).toBeGreaterThanOrEqual(3);
    expect(stats.users.active).toBeGreaterThanOrEqual(3);
    expect(stats.users.suspended).toEqual(expect.any(Number));
    expect(stats.messages.total).toEqual(expect.any(Number));
    expect(stats.conversations.total).toBe(stats.conversations.direct + stats.conversations.groups);
    expect(stats.calls.total).toEqual(expect.any(Number));
    expect(stats.reports.open).toEqual(expect.any(Number));
    expect(stats.files).toMatchObject({ count: expect.any(Number), totalBytes: expect.any(Number) });
    expect(Array.isArray(stats.files.byPurpose)).toBe(true);

    expect(series).toHaveLength(7);
    for (const point of series) {
      expect(point.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(point.users).toEqual(expect.any(Number));
      expect(point.messages).toEqual(expect.any(Number));
    }

    expect(health.status).toBe('operational');
    expect(health.databaseLatencyMs).toEqual(expect.any(Number));
    expect(health.uptimeSeconds).toEqual(expect.any(Number));
    expect(health.memoryUsedMb).toBeGreaterThan(0);
    expect(health.environment).toBe('test');
    expect(health.storageDriver).toBe('local');
    expect(health.socketConnections).toEqual(expect.any(Number));
  });
});

describe('Member management', () => {
  it('lists, searches and filters members with pagination', async () => {
    const search = await admin.get(`/api/admin/users?q=${encodeURIComponent(memberIdentity.username)}`);
    expect(search.status).toBe(200);
    expect(search.body.total).toBe(1);
    expect(search.body.users[0]).toMatchObject({
      username: memberIdentity.username,
      email: memberIdentity.email,
      role: 'USER',
      status: 'ACTIVE',
    });
    expect(search.body.users[0].passwordHash).toBeUndefined();
    expect(search.body.users[0].online).toEqual(expect.any(Boolean));

    const admins = await admin.get('/api/admin/users?role=ADMIN');
    expect(admins.status).toBe(200);
    expect(admins.body.users.every((u: any) => u.role === 'ADMIN')).toBe(true);
    expect(admins.body.users.map((u: any) => u.id)).toContain(admin.user.id);

    const page = await admin.get('/api/admin/users?page=1&limit=2');
    expect(page.status).toBe(200);
    expect(page.body.limit).toBe(2);
    expect(page.body.users.length).toBeLessThanOrEqual(2);
    expect(page.body.totalPages).toBe(Math.max(1, Math.ceil(page.body.total / 2)));
  });

  it('suspends, reactivates and verifies a member while protecting the acting admin', async () => {
    const suspend = await admin.patch(`/api/admin/users/${member.user.id}`, { action: 'SUSPEND', reason: 'Automated test suspension' });
    expect(suspend.status).toBe(200);
    expect(suspend.body.user.status).toBe('SUSPENDED');

    // Existing sessions are revoked and new sign-ins are refused.
    const existingSession = await member.get('/api/auth/me');
    expect([401, 403]).toContain(existingSession.status);
    const blockedLogin = await new Session(app).agent
      .post('/api/auth/login')
      .send({ email: memberIdentity.email, password: TEST_PASSWORD });
    expect(blockedLogin.status).toBe(403);
    expect(blockedLogin.body.error.code).toBe('ACCOUNT_SUSPENDED');

    const activate = await admin.patch(`/api/admin/users/${member.user.id}`, { action: 'ACTIVATE' });
    expect(activate.status).toBe(200);
    expect(activate.body.user.status).toBe('ACTIVE');

    const relogin = new Session(app);
    await relogin.login(memberIdentity.email, TEST_PASSWORD);
    member = relogin;

    const verify = await admin.patch(`/api/admin/users/${member.user.id}`, { action: 'VERIFY_EMAIL' });
    expect(verify.status).toBe(200);
    expect(verify.body.user.emailVerified).toBe(true);

    const selfSuspend = await admin.patch(`/api/admin/users/${admin.user.id}`, { action: 'SUSPEND' });
    expect(selfSuspend.status).toBe(422);
    expect(selfSuspend.body.error.code).toBe('SELF_ACTION');

    const selfRole = await admin.patch(`/api/admin/users/${admin.user.id}`, { action: 'CHANGE_ROLE', role: 'USER' });
    expect(selfRole.status).toBe(422);

    const missing = await admin.patch('/api/admin/users/00000000-0000-0000-0000-000000000000', { action: 'ACTIVATE' });
    expect(missing.status).toBe(404);
  });

  it('grants moderators scoped powers and revokes them when demoted', async () => {
    const promote = await admin.patch(`/api/admin/users/${other.user.id}`, { action: 'CHANGE_ROLE', role: 'MODERATOR' });
    expect(promote.status).toBe(200);
    expect(promote.body.user.role).toBe('MODERATOR');

    // The existing session picks up the new role immediately.
    const stats = await other.get('/api/admin/stats');
    expect(stats.status).toBe(200);

    const settingsRead = await other.get('/api/admin/settings');
    expect(settingsRead.status).toBe(200);
    expect(settingsRead.body.settings).toMatchObject({ registrationEnabled: true, maintenanceMode: false });

    const settingsWrite = await other.patch('/api/admin/settings', { allowGroupCreation: false });
    expect(settingsWrite.status).toBe(403);

    const victim = (await registerUser(app, 'victim')).session;
    const victimSuspend = await other.patch(`/api/admin/users/${victim.user.id}`, { action: 'SUSPEND', reason: 'Moderator test' });
    expect(victimSuspend.status).toBe(200);
    const victimActivate = await other.patch(`/api/admin/users/${victim.user.id}`, { action: 'ACTIVATE' });
    expect(victimActivate.status).toBe(200);

    const forceLogout = await other.patch(`/api/admin/users/${victim.user.id}`, { action: 'FORCE_LOGOUT' });
    expect(forceLogout.status).toBe(200);
    const victimMe = await victim.get('/api/auth/me');
    expect(victimMe.status).toBe(401);

    // Moderators cannot act on staff accounts or change roles.
    const targetAdmin = await other.patch(`/api/admin/users/${admin.user.id}`, { action: 'SUSPEND' });
    expect(targetAdmin.status).toBe(403);
    const roleChange = await other.patch(`/api/admin/users/${member.user.id}`, { action: 'CHANGE_ROLE', role: 'ADMIN' });
    expect(roleChange.status).toBe(403);

    const demote = await admin.patch(`/api/admin/users/${other.user.id}`, { action: 'CHANGE_ROLE', role: 'USER' });
    expect(demote.status).toBe(200);
    expect(demote.body.user.role).toBe('USER');
    const afterDemote = await other.get('/api/admin/stats');
    expect(afterDemote.status).toBe(403);
  });
});

describe('Report review queue', () => {
  it('lists reports with context, resolves them with a note and notifies the reporter', async () => {
    const conv = await member.post('/api/conversations/direct', { userId: other.user.id });
    expect(conv.status).toBe(201);
    directId = conv.body.conversation.id;
    const message = await member.post(`/api/conversations/${directId}/messages`, { content: 'Reported message body' });
    expect(message.status).toBe(201);

    const created = await other.post('/api/reports', {
      targetType: 'MESSAGE',
      messageId: message.body.message.id,
      reason: 'Harassment',
      details: 'Please review this message.',
    });
    expect(created.status).toBe(201);
    reportId = created.body.report.id;

    const queue = await admin.get('/api/admin/reports?status=OPEN');
    expect(queue.status).toBe(200);
    const item = queue.body.reports.find((r: any) => r.id === reportId);
    expect(item).toBeTruthy();
    expect(item).toMatchObject({ targetType: 'MESSAGE', reason: 'Harassment', status: 'OPEN' });
    expect(item.reporter.username).toBe(otherIdentity.username);
    expect(item.message).toMatchObject({
      content: 'Reported message body',
      conversationName: 'Direct conversation',
    });
    expect(item.message.sender.username).toBe(memberIdentity.username);

    const resolve = await admin.patch(`/api/admin/reports/${reportId}`, {
      status: 'RESOLVED',
      resolutionNote: 'Action taken by the test moderator.',
    });
    expect(resolve.status).toBe(200);
    expect(resolve.body.report).toMatchObject({ id: reportId, status: 'RESOLVED', resolutionNote: 'Action taken by the test moderator.' });
    expect(resolve.body.report.reviewedAt).toBeTruthy();

    const notifications = await other.get('/api/notifications');
    expect(notifications.body.notifications.some((n: any) => n.type === 'REPORT_UPDATE' && /resolved/i.test(n.title))).toBe(true);

    const resolvedQueue = await admin.get('/api/admin/reports?status=RESOLVED');
    expect(resolvedQueue.body.reports.map((r: any) => r.id)).toContain(reportId);

    const reopen = await admin.patch(`/api/admin/reports/${reportId}`, { status: 'OPEN' });
    expect(reopen.status).toBe(200);
    expect(reopen.body.report.status).toBe('OPEN');

    const dismiss = await admin.patch(`/api/admin/reports/${reportId}`, { status: 'DISMISSED', resolutionNote: 'No rule was broken.' });
    expect(dismiss.status).toBe(200);
    expect(dismiss.body.report.status).toBe('DISMISSED');

    const missing = await admin.patch('/api/admin/reports/00000000-0000-0000-0000-000000000000', { status: 'RESOLVED' });
    expect(missing.status).toBe(404);
  });
});

describe('Platform settings', () => {
  it('updates settings, enforces registration and maintenance modes, and validates input', async () => {
    const initial = await admin.get('/api/admin/settings');
    expect(initial.status).toBe(200);
    expect(initial.body.maxUploadMbCap).toBe(25);
    expect(initial.body.settings).toMatchObject({
      registrationEnabled: true,
      maintenanceMode: false,
      allowGroupCreation: true,
      groupCallsEnabled: true,
    });

    const noChanges = await admin.patch('/api/admin/settings', {});
    expect(noChanges.status).toBe(422);
    expect(noChanges.body.error.code).toBe('NO_CHANGES');

    const tooBig = await admin.patch('/api/admin/settings', { maxUploadMb: 999 });
    expect(tooBig.status).toBe(422);

    const shortMessage = await admin.patch('/api/admin/settings', { maintenanceMessage: 'x' });
    expect(shortMessage.status).toBe(422);

    // Close registration.
    const close = await admin.patch('/api/admin/settings', { registrationEnabled: false });
    expect(close.status).toBe(200);
    expect(close.body.settings.registrationEnabled).toBe(false);
    const configClosed = await new Session(app).get('/api/config');
    expect(configClosed.body.registrationEnabled).toBe(false);
    const registerClosed = await new Session(app).agent.post('/api/auth/register').send({
      name: 'Blocked Signup',
      username: `blocked_${Date.now().toString(36)}`,
      email: `blocked_${Date.now().toString(36)}@test.veyra.local`,
      password: 'VeyraTest!2026',
    });
    expect(registerClosed.status).toBe(403);
    expect(registerClosed.body.error.code).toBe('REGISTRATION_DISABLED');

    const reopen = await admin.patch('/api/admin/settings', { registrationEnabled: true });
    expect(reopen.body.settings.registrationEnabled).toBe(true);

    // Upload limit is reflected in the public config.
    const limit = await admin.patch('/api/admin/settings', { maxUploadMb: 5 });
    expect(limit.status).toBe(200);
    expect(limit.body.settings.maxUploadMb).toBe(5);
    const configLimit = await new Session(app).get('/api/config');
    expect(configLimit.body.maxUploadMb).toBe(5);
    await admin.patch('/api/admin/settings', { maxUploadMb: 25 });

    // Maintenance mode pauses member mutations but keeps admin tools and sign-in available.
    const memberSession = new Session(app);
    await memberSession.login(memberIdentity.email, TEST_PASSWORD);
    const on = await admin.patch('/api/admin/settings', {
      maintenanceMode: true,
      maintenanceMessage: 'Veyra is briefly offline for maintenance.',
    });
    expect(on.status).toBe(200);
    expect(on.body.settings.maintenanceMode).toBe(true);

    const paused = await memberSession.post(`/api/conversations/${directId}/messages`, { content: 'During maintenance' });
    expect(paused.status).toBe(503);
    expect(paused.body.error.code).toBe('MAINTENANCE');

    const adminStillWorks = await admin.patch('/api/admin/settings', { groupCallsEnabled: false });
    expect(adminStillWorks.status).toBe(200);
    expect(adminStillWorks.body.settings.groupCallsEnabled).toBe(false);

    const off = await admin.patch('/api/admin/settings', { maintenanceMode: false, groupCallsEnabled: true });
    expect(off.status).toBe(200);
    const resumed = await memberSession.post(`/api/conversations/${directId}/messages`, { content: 'Back online' });
    expect(resumed.status).toBe(201);
  });
});

describe('Security log and storage insights', () => {
  it('records administrative actions in the security log with filters', async () => {
    const res = await admin.get('/api/admin/security-events?severity=WARNING&limit=10');
    expect(res.status).toBe(200);
    expect(res.body.events.length).toBeGreaterThan(0);
    expect(res.body.events.length).toBeLessThanOrEqual(10);
    expect(res.body.events.every((e: any) => e.severity === 'WARNING')).toBe(true);
    expect(res.body.events[0]).toMatchObject({
      id: expect.any(String),
      type: expect.any(String),
      createdAt: expect.any(String),
    });

    const types = res.body.events.map((e: any) => e.type);
    expect(types.some((t: string) => ['ACCOUNT_SUSPENDED', 'PLATFORM_SETTINGS_UPDATED', 'ROLE_CHANGED', 'SESSIONS_REVOKED_BY_ADMIN'].includes(t))).toBe(true);

    const filtered = await admin.get('/api/admin/security-events?type=ACCOUNT');
    expect(filtered.status).toBe(200);
    expect(filtered.body.events.every((e: any) => e.type.toUpperCase().includes('ACCOUNT'))).toBe(true);

    const page = await admin.get('/api/admin/security-events?page=1&limit=3');
    expect(page.status).toBe(200);
    expect(page.body.limit).toBe(3);
    expect(page.body.events.length).toBeLessThanOrEqual(3);
  });

  it('summarises storage usage by category, owner and recent files', async () => {
    const res = await admin.get('/api/admin/storage');
    expect(res.status).toBe(200);
    expect(res.body.total).toMatchObject({ count: expect.any(Number), bytes: expect.any(Number) });
    expect(Array.isArray(res.body.byPurpose)).toBe(true);
    expect(Array.isArray(res.body.topOwners)).toBe(true);
    expect(Array.isArray(res.body.recentFiles)).toBe(true);
    for (const row of res.body.byPurpose) {
      expect(row).toMatchObject({ purpose: expect.any(String), count: expect.any(Number), bytes: expect.any(Number) });
    }
  });
});
