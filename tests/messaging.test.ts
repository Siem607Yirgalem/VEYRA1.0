import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Express } from 'express';
import sharp from 'sharp';
import { io as createSocket, type Socket } from 'socket.io-client';
import { createApp } from '../server/src/app';
import { setupSocket } from '../server/src/socket';
import { prisma } from '../server/src/lib/prisma';
import { Session, connectUsers, registerUser } from './helpers';

let app: Express;
let alice: Session;
let bob: Session;
let carol: Session;
let directId = '';
let firstMessageId = '';

async function upload(session: Session, files: { buffer: Buffer; filename: string; contentType?: string }[]) {
  let req = session.agent.post('/api/uploads').set('X-CSRF-Token', session.csrf);
  for (const file of files) {
    req = req.attach('files', file.buffer, {
      filename: file.filename,
      contentType: file.contentType || 'application/octet-stream',
    });
  }
  return req;
}

function waitForEvent<T = any>(socket: Socket, event: string, timeoutMs = 5000): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      reject(new Error(`Timed out waiting for socket event "${event}"`));
    }, timeoutMs);
    const handler = (payload: T) => {
      clearTimeout(timer);
      resolve(payload);
    };
    socket.once(event, handler);
  });
}

function connectSocket(port: number, cookie: string): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = createSocket(`http://127.0.0.1:${port}`, {
      path: '/socket.io',
      transports: ['websocket'],
      reconnection: false,
      extraHeaders: { cookie },
    });
    const timer = setTimeout(() => {
      socket.close();
      reject(new Error('Socket connection timed out'));
    }, 5000);
    socket.once('connect', () => {
      clearTimeout(timer);
      resolve(socket);
    });
    socket.once('connect_error', (err) => {
      clearTimeout(timer);
      socket.close();
      reject(err);
    });
  });
}

beforeAll(async () => {
  app = createApp();
  alice = (await registerUser(app, 'alice')).session;
  bob = (await registerUser(app, 'bob')).session;
  carol = (await registerUser(app, 'carol')).session;
  await connectUsers(alice, bob);
  await connectUsers(carol, bob);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('Contacts and friend requests', () => {
  it('sends, lists and accepts friend requests and notifies the recipient', async () => {
    const dave = (await registerUser(app, 'dave')).session;
    const erin = (await registerUser(app, 'erin')).session;

    const send = await dave.post('/api/contacts/requests', { username: erin.user.username });
    expect(send.status).toBe(201);
    expect(send.body.autoAccepted).toBe(false);
    const requestId = send.body.request.id;

    const duplicate = await dave.post('/api/contacts/requests', { userId: erin.user.id });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('REQUEST_EXISTS');

    const self = await dave.post('/api/contacts/requests', { userId: dave.user.id });
    expect(self.status).toBe(422);
    expect(self.body.error.code).toBe('SELF_REQUEST');

    const erinRequests = await erin.get('/api/contacts/requests');
    expect(erinRequests.status).toBe(200);
    expect(erinRequests.body.incoming.map((r: any) => r.user.username)).toContain(dave.user.username);
    expect(erinRequests.body.incoming[0].direction).toBe('incoming');

    const daveRequests = await dave.get('/api/contacts/requests');
    expect(daveRequests.body.outgoing.map((r: any) => r.user.username)).toContain(erin.user.username);

    // The recipient was notified about the request.
    const notifications = await erin.get('/api/notifications');
    expect(notifications.status).toBe(200);
    expect(notifications.body.unreadCount).toBeGreaterThanOrEqual(1);
    expect(notifications.body.notifications.some((n: any) => n.type === 'FRIEND_REQUEST')).toBe(true);

    const accept = await erin.post(`/api/contacts/requests/${requestId}/accept`);
    expect(accept.status).toBe(200);
    expect(accept.body.contact.username).toBe(dave.user.username);

    const erinContacts = await erin.get('/api/contacts');
    expect(erinContacts.body.contacts.map((c: any) => c.username)).toContain(dave.user.username);
    const daveContacts = await dave.get('/api/contacts');
    expect(daveContacts.body.contacts.map((c: any) => c.username)).toContain(erin.user.username);

    const search = await dave.get(`/api/users/search?q=${encodeURIComponent(erin.user.username)}`);
    expect(search.status).toBe(200);
    expect(search.body.users[0]).toMatchObject({ username: erin.user.username, isContact: true });

    const readAll = await erin.post('/api/notifications/read-all');
    expect(readAll.status).toBe(200);
    const afterRead = await erin.get('/api/notifications');
    expect(afterRead.body.unreadCount).toBe(0);
  });

  it('cancels outgoing requests and rejects incoming ones', async () => {
    const frank = (await registerUser(app, 'frank')).session;
    const grace = (await registerUser(app, 'grace')).session;

    const first = await frank.post('/api/contacts/requests', { userId: grace.user.id });
    expect(first.status).toBe(201);
    const cancel = await frank.delete(`/api/contacts/requests/${first.body.request.id}`);
    expect(cancel.status).toBe(200);

    const graceIncoming = await grace.get('/api/contacts/requests');
    expect(graceIncoming.body.incoming).toHaveLength(0);

    const second = await grace.post('/api/contacts/requests', { userId: frank.user.id });
    expect(second.status).toBe(201);
    const reject = await frank.post(`/api/contacts/requests/${second.body.request.id}/reject`);
    expect(reject.status).toBe(200);
    const frankIncoming = await frank.get('/api/contacts/requests');
    expect(frankIncoming.body.incoming).toHaveLength(0);

    // A rejected request cannot be accepted afterwards.
    const lateAccept = await frank.post(`/api/contacts/requests/${second.body.request.id}/accept`);
    expect(lateAccept.status).toBe(409);
    expect(lateAccept.body.error.code).toBe('REQUEST_HANDLED');
  });

  it('suggests people to add and keeps suggestions free of existing contacts', async () => {
    const suggestions = await alice.get('/api/users/suggestions');
    expect(suggestions.status).toBe(200);
    const names = suggestions.body.users.map((u: any) => u.username);
    expect(names).not.toContain(bob.user.username);
    expect(suggestions.body.users.every((u: any) => u.requestDirection === null || u.requestDirection === undefined)).toBe(true);
  });
});

describe('Direct conversations and messages', () => {
  it('creates a direct conversation idempotently and enforces contact rules', async () => {
    const created = await alice.post('/api/conversations/direct', { userId: bob.user.id });
    expect(created.status).toBe(201);
    expect(created.body.conversation.type).toBe('DIRECT');
    expect(created.body.conversation.otherUser.id).toBe(bob.user.id);
    directId = created.body.conversation.id;

    const again = await alice.post('/api/conversations/direct', { userId: bob.user.id });
    expect(again.status).toBe(200);
    expect(again.body.conversation.id).toBe(directId);

    const self = await alice.post('/api/conversations/direct', { userId: alice.user.id });
    expect(self.status).toBe(422);
    expect(self.body.error.code).toBe('SELF_CONVERSATION');

    const nonContact = await alice.post('/api/conversations/direct', { userId: carol.user.id });
    expect(nonContact.status).toBe(403);
    expect(nonContact.body.error.code).toBe('NOT_CONTACTS');
  });

  it('sends, replies, edits, reacts, pins, searches, forwards and deletes messages', async () => {
    const sent = await alice.post(`/api/conversations/${directId}/messages`, { content: 'Hello Bob 👋' });
    expect(sent.status).toBe(201);
    firstMessageId = sent.body.message.id;
    expect(sent.body.message).toMatchObject({ conversationId: directId, senderId: alice.user.id, content: 'Hello Bob 👋' });
    expect(sent.body.deduplicated).toBe(false);

    // Bob sees the conversation with an unread badge until he reads it.
    const bobList = await bob.get('/api/conversations');
    const bobConv = bobList.body.conversations.find((c: any) => c.id === directId);
    expect(bobConv).toBeTruthy();
    expect(bobConv.unreadCount).toBeGreaterThanOrEqual(1);
    expect(bobConv.lastMessage.preview).toContain('Hello Bob');

    const bobMessages = await bob.get(`/api/conversations/${directId}/messages`);
    expect(bobMessages.status).toBe(200);
    expect(bobMessages.body.messages.map((m: any) => m.id)).toContain(firstMessageId);

    const read = await bob.post(`/api/conversations/${directId}/read`);
    expect(read.status).toBe(200);
    const bobListAfter = await bob.get('/api/conversations');
    expect(bobListAfter.body.conversations.find((c: any) => c.id === directId).unreadCount).toBe(0);

    // Client message IDs make sending idempotent.
    const dedupeKey = `cmid-${Date.now()}`;
    const firstTry = await alice.post(`/api/conversations/${directId}/messages`, { content: 'Dedupe me', clientMessageId: dedupeKey });
    expect(firstTry.status).toBe(201);
    const secondTry = await alice.post(`/api/conversations/${directId}/messages`, { content: 'Dedupe me', clientMessageId: dedupeKey });
    expect([200, 201]).toContain(secondTry.status);
    expect(secondTry.body.deduplicated).toBe(true);
    expect(secondTry.body.message.id).toBe(firstTry.body.message.id);

    // Replies carry a preview of the quoted message.
    const reply = await bob.post(`/api/conversations/${directId}/messages`, { content: 'Hi Alice!', replyToId: firstMessageId });
    expect(reply.status).toBe(201);
    expect(reply.body.message.replyTo).toMatchObject({ id: firstMessageId, senderName: alice.user.name });
    expect(reply.body.message.replyTo.content).toBe('Hello Bob 👋');

    // Editing is restricted to the author.
    const edit = await alice.patch(`/api/messages/${firstMessageId}`, { content: 'Hello Bob, edited' });
    expect(edit.status).toBe(200);
    expect(edit.body.message.content).toBe('Hello Bob, edited');
    expect(edit.body.message.editedAt).toBeTruthy();
    const forbiddenEdit = await bob.patch(`/api/messages/${firstMessageId}`, { content: 'Hijacked' });
    expect(forbiddenEdit.status).toBe(403);
    expect(forbiddenEdit.body.error.code).toBe('FORBIDDEN');

    // Reactions toggle per user.
    const react = await bob.post(`/api/messages/${firstMessageId}/reactions`, { emoji: '👍' });
    expect(react.status).toBe(200);
    expect(react.body.reactions.find((r: any) => r.emoji === '👍')).toMatchObject({ count: 1 });
    expect(react.body.reactions.find((r: any) => r.emoji === '👍').userIds).toContain(bob.user.id);
    const unreact = await bob.post(`/api/messages/${firstMessageId}/reactions`, { emoji: '👍' });
    expect(unreact.status).toBe(200);
    const thumbs = unreact.body.reactions.find((r: any) => r.emoji === '👍');
    expect(thumbs?.count ?? 0).toBe(0);

    // Pinning shows up in the pinned list until unpinned.
    const pin = await alice.post(`/api/messages/${firstMessageId}/pin`, { pinned: true });
    expect(pin.status).toBe(200);
    expect(pin.body.message.pinnedAt).toBeTruthy();
    const pinned = await bob.get(`/api/conversations/${directId}/pinned`);
    expect(pinned.status).toBe(200);
    expect(pinned.body.messages.map((m: any) => m.id)).toContain(firstMessageId);
    const unpin = await alice.post(`/api/messages/${firstMessageId}/pin`, { pinned: false });
    expect(unpin.status).toBe(200);
    const pinnedAfter = await bob.get(`/api/conversations/${directId}/pinned`);
    expect(pinnedAfter.body.messages.map((m: any) => m.id)).not.toContain(firstMessageId);

    // Search finds edited text.
    const search = await bob.get(`/api/conversations/${directId}/messages/search?q=edited`);
    expect(search.status).toBe(200);
    expect(search.body.results.map((r: any) => r.id)).toContain(firstMessageId);

    // Forwarding copies the message into another conversation Bob belongs to.
    const bobCarolConv = await bob.post('/api/conversations/direct', { userId: carol.user.id });
    expect(bobCarolConv.status).toBe(201);
    const forward = await bob.post(`/api/messages/${firstMessageId}/forward`, {
      conversationIds: [bobCarolConv.body.conversation.id],
    });
    expect([200, 201]).toContain(forward.status);
    const carolMessages = await carol.get(`/api/conversations/${bobCarolConv.body.conversation.id}/messages`);
    const forwarded = carolMessages.body.messages.find((m: any) => m.forwarded === true);
    expect(forwarded).toBeTruthy();
    expect(forwarded.content).toBe('Hello Bob, edited');

    // Empty messages are rejected.
    const empty = await alice.post(`/api/conversations/${directId}/messages`, { content: '   ' });
    expect(empty.status).toBe(422);
    expect(empty.body.error.code).toBe('EMPTY_MESSAGE');

    // Deleting tombstones the message and blocks further edits/reactions.
    const removed = await alice.delete(`/api/messages/${firstMessageId}`);
    expect(removed.status).toBe(200);
    expect(removed.body.message.deletedAt).toBeTruthy();
    expect(removed.body.message.content).toBeNull();
    const editDeleted = await alice.patch(`/api/messages/${firstMessageId}`, { content: 'Too late' });
    expect(editDeleted.status).toBe(409);
    expect(editDeleted.body.error.code).toBe('MESSAGE_DELETED');
    const reactDeleted = await bob.post(`/api/messages/${firstMessageId}/reactions`, { emoji: '😂' });
    expect(reactDeleted.status).toBe(409);

    // Outsiders cannot read the conversation.
    const outsiderConv = await carol.get(`/api/conversations/${directId}`);
    expect(outsiderConv.status).toBe(404);
    const outsiderMessages = await carol.get(`/api/conversations/${directId}/messages`);
    expect(outsiderMessages.status).toBe(404);
  });

  it('stores per-member conversation settings such as pin and mute', async () => {
    const res = await alice.patch(`/api/conversations/${directId}/settings`, { isPinned: true, isMuted: true });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ conversationId: directId, isPinned: true, isMuted: true });

    const aliceConvs = await alice.get('/api/conversations');
    const aliceConv = aliceConvs.body.conversations.find((c: any) => c.id === directId);
    expect(aliceConv).toMatchObject({ isPinned: true, isMuted: true });

    const bobConvs = await bob.get('/api/conversations');
    const bobConv = bobConvs.body.conversations.find((c: any) => c.id === directId);
    expect(bobConv).toMatchObject({ isPinned: false, isMuted: false });

    const unpin = await alice.patch(`/api/conversations/${directId}/settings`, { isPinned: false });
    expect(unpin.body.isPinned).toBe(false);
  });
});

describe('File uploads and attachments', () => {
  it('validates uploads, attaches files to messages and enforces private access', async () => {
    const notes = await upload(alice, [{ buffer: Buffer.from('Veyra test notes'), filename: 'notes.txt', contentType: 'text/plain' }]);
    expect(notes.status).toBe(201);
    const noteFile = notes.body.files[0];
    expect(noteFile).toMatchObject({ fileName: 'notes.txt', kind: 'DOCUMENT', url: `/api/files/${noteFile.id}` });
    expect(noteFile.size).toBe(Buffer.byteLength('Veyra test notes'));

    const png = await sharp({ create: { width: 16, height: 16, channels: 3, background: { r: 90, g: 79, b: 234 } } })
      .png()
      .toBuffer();
    const image = await upload(alice, [{ buffer: png, filename: 'swatch.png', contentType: 'image/png' }]);
    expect(image.status).toBe(201);
    const imageFile = image.body.files[0];
    expect(imageFile).toMatchObject({ kind: 'IMAGE', fileName: 'swatch.png', width: 16, height: 16 });
    expect(imageFile.thumbnailUrl).toBeTruthy();

    const unsupported = await upload(alice, [{ buffer: Buffer.from('MZ'), filename: 'malware.exe' }]);
    expect(unsupported.status).toBe(415);
    expect(unsupported.body.error.code).toBe('UNSUPPORTED_FILE_TYPE');

    const mismatch = await upload(alice, [{ buffer: Buffer.from('not really a pdf'), filename: 'fake.pdf', contentType: 'application/pdf' }]);
    expect(mismatch.status).toBe(415);
    expect(mismatch.body.error.code).toBe('FILE_CONTENT_MISMATCH');

    const empty = await alice.agent.post('/api/uploads').set('X-CSRF-Token', alice.csrf);
    expect(empty.status).toBe(422);
    expect(empty.body.error.code).toBe('NO_FILES');

    const anonymous = await new Session(app).agent
      .post('/api/uploads')
      .attach('files', Buffer.from('nope'), { filename: 'anon.txt', contentType: 'text/plain' });
    expect(anonymous.status).toBe(401);

    const message = await alice.post(`/api/conversations/${directId}/messages`, {
      content: 'Files attached',
      attachmentIds: [noteFile.id, imageFile.id],
    });
    expect(message.status).toBe(201);
    expect(message.body.message.attachments).toHaveLength(2);
    expect(message.body.message.attachments.map((a: any) => a.kind).sort()).toEqual(['DOCUMENT', 'IMAGE']);

    // Attachments cannot be reused in a second message.
    const reused = await alice.post(`/api/conversations/${directId}/messages`, { attachmentIds: [noteFile.id] });
    expect(reused.status).toBe(422);
    expect(reused.body.error.code).toBe('ATTACHMENT_ALREADY_USED');

    // Conversation members can download; outsiders and anonymous visitors cannot.
    const download = await bob.get(`/api/files/${noteFile.id}`);
    expect(download.status).toBe(200);
    expect(download.text).toContain('Veyra test notes');
    const downloadHeader = await bob.get(`/api/files/${noteFile.id}?download=1`);
    expect(downloadHeader.status).toBe(200);
    expect(String(downloadHeader.headers['content-disposition'] || '')).toContain('attachment');
    const outsider = await carol.get(`/api/files/${noteFile.id}`);
    expect([403, 404]).toContain(outsider.status);
    const anonDownload = await new Session(app).get(`/api/files/${noteFile.id}`);
    expect(anonDownload.status).toBe(401);

    // The media gallery lists uploaded attachments.
    const media = await bob.get(`/api/conversations/${directId}/media`);
    expect(media.status).toBe(200);
    expect(media.body.items.map((i: any) => i.fileName)).toEqual(expect.arrayContaining(['notes.txt', 'swatch.png']));
  });
});

describe('Group chats, roles and invites', () => {
  it('creates a group, manages roles, invite links and membership', async () => {
    const created = await alice.post('/api/groups', {
      name: 'Design Crew',
      description: 'Testing group flows',
      memberIds: [bob.user.id],
    });
    expect(created.status).toBe(201);
    const groupId = created.body.groupId;
    const conversation = created.body.conversation;
    expect(conversation).toMatchObject({ type: 'GROUP', name: 'Design Crew', memberCount: 2, role: 'OWNER' });

    const bobView = await bob.get(`/api/conversations/${conversation.id}`);
    expect(bobView.status).toBe(200);
    expect(bobView.body.conversation.memberCount).toBe(2);

    const groupMessage = await bob.post(`/api/conversations/${conversation.id}/messages`, { content: 'Hey team!' });
    expect(groupMessage.status).toBe(201);

    const outsider = await carol.get(`/api/conversations/${conversation.id}`);
    expect(outsider.status).toBe(404);

    // Members can invite people by default; the owner can restrict that.
    const memberInvite = await bob.post(`/api/groups/${groupId}/invites`);
    expect(memberInvite.status).toBe(201);

    const restrict = await alice.patch(`/api/groups/${groupId}`, { onlyAdminsCanEdit: true, onlyAdminsCanAddMembers: true });
    expect(restrict.status).toBe(200);
    expect(restrict.body.conversation.group).toMatchObject({ onlyAdminsCanEdit: true, onlyAdminsCanAddMembers: true });

    const blockedInvite = await bob.post(`/api/groups/${groupId}/invites`);
    expect(blockedInvite.status).toBe(403);
    const blockedEdit = await bob.patch(`/api/groups/${groupId}`, { name: 'Bob was here' });
    expect(blockedEdit.status).toBe(403);
    const memberRemove = await bob.delete(`/api/groups/${groupId}/members/${alice.user.id}`);
    expect(memberRemove.status).toBe(403);

    const renamed = await alice.patch(`/api/groups/${groupId}`, { name: 'Design Crew HQ' });
    expect(renamed.status).toBe(200);
    expect(renamed.body.conversation.name).toBe('Design Crew HQ');

    // Owner creates an invite link; Carol previews and accepts it.
    const inviteRes = await alice.post(`/api/groups/${groupId}/invites`);
    expect(inviteRes.status).toBe(201);
    const inviteCode = inviteRes.body.invite.code;
    expect(inviteRes.body.invite.url).toContain(`/invite/${inviteCode}`);

    const preview = await new Session(app).get(`/api/invitations/${inviteCode}`);
    expect(preview.status).toBe(200);
    expect(preview.body.invite).toMatchObject({ type: 'GROUP', valid: true });
    expect(preview.body.invite.group.name).toBe('Design Crew HQ');

    const accept = await carol.post(`/api/invitations/${inviteCode}/accept`);
    expect(accept.status).toBe(200);
    expect(accept.body).toMatchObject({ type: 'GROUP', conversationId: conversation.id });

    const carolView = await carol.get(`/api/conversations/${conversation.id}`);
    expect(carolView.status).toBe(200);
    expect(carolView.body.conversation.memberCount).toBe(3);
    const carolMessage = await carol.post(`/api/conversations/${conversation.id}/messages`, { content: 'Glad to be here' });
    expect(carolMessage.status).toBe(201);

    const members = await alice.get(`/api/groups/${groupId}/members`);
    expect(members.status).toBe(200);
    expect(members.body.members).toHaveLength(3);
    expect(members.body.members.find((m: any) => m.id === alice.user.id).role).toBe('OWNER');

    // Owner promotes Carol to admin, who can then manage invites but not the owner.
    const promote = await alice.patch(`/api/groups/${groupId}/members/${carol.user.id}`, { role: 'ADMIN' });
    expect(promote.status).toBe(200);
    const membersAfter = await alice.get(`/api/groups/${groupId}/members`);
    expect(membersAfter.body.members.find((m: any) => m.id === carol.user.id).role).toBe('ADMIN');

    const adminInvite = await carol.post(`/api/groups/${groupId}/invites`);
    expect(adminInvite.status).toBe(201);
    const demoteOwner = await carol.patch(`/api/groups/${groupId}/members/${alice.user.id}`, { role: 'MEMBER' });
    expect(demoteOwner.status).toBeGreaterThanOrEqual(400);

    // Removing Bob revokes his access immediately.
    const remove = await alice.delete(`/api/groups/${groupId}/members/${bob.user.id}`);
    expect(remove.status).toBe(200);
    const bobAfter = await bob.get(`/api/conversations/${conversation.id}`);
    expect(bobAfter.status).toBe(404);
    const bobSendAfter = await bob.post(`/api/conversations/${conversation.id}/messages`, { content: 'Still here?' });
    expect(bobSendAfter.status).toBe(404);

    // Carol can leave on her own.
    const leave = await carol.post(`/api/groups/${groupId}/leave`);
    expect(leave.status).toBe(200);
    const carolAfter = await carol.get(`/api/conversations/${conversation.id}`);
    expect(carolAfter.status).toBe(404);
  });

  it('rejects registrations that use an invalid invite code', async () => {
    const session = new Session(app);
    const res = await session.agent.post('/api/auth/register').send({
      name: 'Invite Tester',
      username: `invite_${Date.now().toString(36)}`,
      email: `invite_${Date.now().toString(36)}@test.veyra.local`,
      password: 'VeyraTest!2026',
      inviteCode: 'NOT-A-REAL-CODE',
    });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('INVALID_INVITE');
  });
});

describe('Blocking, reporting and personal invitations', () => {
  it('blocks and unblocks users, hiding them from search and blocking messages', async () => {
    const frank = (await registerUser(app, 'frank2')).session;
    const grace = (await registerUser(app, 'grace2')).session;
    await connectUsers(frank, grace);

    const conv = await grace.post('/api/conversations/direct', { userId: frank.user.id });
    expect(conv.status).toBe(201);
    const convId = conv.body.conversation.id;
    const hello = await grace.post(`/api/conversations/${convId}/messages`, { content: 'Hello Frank' });
    expect(hello.status).toBe(201);

    const selfBlock = await frank.post(`/api/contacts/${frank.user.id}/block`);
    expect(selfBlock.status).toBe(422);
    expect(selfBlock.body.error.code).toBe('SELF_BLOCK');

    const block = await frank.post(`/api/contacts/${grace.user.id}/block`);
    expect(block.status).toBe(200);

    const blockedList = await frank.get('/api/contacts/blocked');
    expect(blockedList.body.users.map((u: any) => u.username)).toContain(grace.user.username);

    const frankSearch = await frank.get(`/api/users/search?q=${encodeURIComponent(grace.user.username)}`);
    expect(frankSearch.body.users).toHaveLength(0);
    const graceSearch = await grace.get(`/api/users/search?q=${encodeURIComponent(frank.user.username)}`);
    expect(graceSearch.body.users).toHaveLength(0);

    const frankSend = await frank.post(`/api/conversations/${convId}/messages`, { content: 'Trying to talk' });
    expect(frankSend.status).toBe(403);
    expect(frankSend.body.error.code).toBe('YOU_BLOCKED_USER');
    const graceSend = await grace.post(`/api/conversations/${convId}/messages`, { content: 'Hello?' });
    expect(graceSend.status).toBe(403);
    expect(graceSend.body.error.code).toBe('BLOCKED');

    const requestWhileBlocked = await grace.post('/api/contacts/requests', { userId: frank.user.id });
    expect(requestWhileBlocked.status).toBe(403);
    expect(requestWhileBlocked.body.error.code).toBe('BLOCKED');

    const unblock = await frank.delete(`/api/contacts/${grace.user.id}/block`);
    expect(unblock.status).toBe(200);
    const frankSearchAgain = await frank.get(`/api/users/search?q=${encodeURIComponent(grace.user.username)}`);
    expect(frankSearchAgain.body.users.map((u: any) => u.username)).toContain(grace.user.username);

    // Blocking removed the friendship, so they must reconnect before messaging again.
    const afterUnblock = await grace.post(`/api/conversations/${convId}/messages`, { content: 'Hello again' });
    expect(afterUnblock.status).toBe(403);
    expect(afterUnblock.body.error.code).toBe('NOT_CONTACTS');

    await connectUsers(grace, frank);
    const reconnect = await grace.post(`/api/conversations/${convId}/messages`, { content: 'Hello again' });
    expect(reconnect.status).toBe(201);
  });

  it('reports messages and users, rejecting duplicates and invalid reasons', async () => {
    const reply = await bob.post(`/api/conversations/${directId}/messages`, { content: 'Message to report' });
    expect(reply.status).toBe(201);
    const messageId = reply.body.message.id;

    const report = await alice.post('/api/reports', {
      targetType: 'MESSAGE',
      messageId,
      reason: 'Harassment',
      details: 'Automated test report details',
    });
    expect(report.status).toBe(201);
    expect(report.body.report).toMatchObject({ status: 'OPEN' });
    expect(report.body.report.id).toEqual(expect.any(String));

    const duplicate = await alice.post('/api/reports', { targetType: 'MESSAGE', messageId, reason: 'Harassment' });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('ALREADY_REPORTED');

    const ownMessage = await alice.post(`/api/conversations/${directId}/messages`, { content: 'My own message' });
    expect(ownMessage.status).toBe(201);
    const selfReport = await alice.post('/api/reports', {
      targetType: 'MESSAGE',
      messageId: ownMessage.body.message.id,
      reason: 'Harassment',
    });
    expect(selfReport.status).toBe(422);
    expect(selfReport.body.error.code).toBe('SELF_REPORT');

    const userReport = await alice.post('/api/reports', {
      targetType: 'USER',
      targetUserId: carol.user.id,
      reason: 'Spam or scam',
    });
    expect(userReport.status).toBe(201);

    const invalid = await alice.post('/api/reports', { targetType: 'USER', targetUserId: carol.user.id, reason: 'x' });
    expect(invalid.status).toBe(422);
  });

  it('creates personal invite links that connect newly registered members', async () => {
    const created = await alice.post('/api/invitations', { email: 'friend@test.veyra.local' });
    expect(created.status).toBe(201);
    const invitation = created.body.invitation;
    expect(invitation.url).toContain(`/invite/${invitation.code}`);
    expect(created.body.devEmailUrl).toContain(invitation.code);

    const list = await alice.get('/api/invitations');
    expect(list.body.invitations.map((i: any) => i.code)).toContain(invitation.code);

    const preview = await new Session(app).get(`/api/invitations/${invitation.code}`);
    expect(preview.status).toBe(200);
    expect(preview.body.invite).toMatchObject({ type: 'REGISTRATION', valid: true });
    expect(preview.body.invite.inviter.username).toBe(alice.user.username);

    const heidi = (await registerUser(app, 'heidi', invitation.code)).session;
    const aliceContacts = await alice.get('/api/contacts');
    expect(aliceContacts.body.contacts.map((c: any) => c.username)).toContain(heidi.user.username);
    const heidiContacts = await heidi.get('/api/contacts');
    expect(heidiContacts.body.contacts.map((c: any) => c.username)).toContain(alice.user.username);

    const revoke = await alice.delete(`/api/invitations/${invitation.id}`);
    expect(revoke.status).toBe(200);
    const afterRevoke = await new Session(app).get(`/api/invitations/${invitation.code}`);
    expect(afterRevoke.status).toBe(200);
    expect(afterRevoke.body.invite.valid).toBe(false);

    const acceptRevoked = await heidi.post(`/api/invitations/${invitation.code}/accept`);
    expect(acceptRevoked.status).toBe(410);
    expect(acceptRevoked.body.error.code).toBe('INVITE_EXPIRED');

    const unknown = await new Session(app).get('/api/invitations/DOESNOTEXIST');
    expect(unknown.status).toBe(404);
  });
});

describe('Realtime messaging and call signaling', () => {
  it('delivers typing indicators, new messages and call events over Socket.IO', async () => {
    const server = http.createServer(app);
    const io = await setupSocket(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;

    let aliceSocket: Socket | null = null;
    let bobSocket: Socket | null = null;
    try {
      // Sockets without a valid session cookie are rejected.
      await expect(connectSocket(port, 'veyra_session=invalid-token')).rejects.toThrow();

      aliceSocket = await connectSocket(port, alice.cookie);
      bobSocket = await connectSocket(port, bob.cookie);
      // Give the server a moment to finish joining conversation rooms.
      await new Promise((resolve) => setTimeout(resolve, 400));

      const typingPromise = waitForEvent(bobSocket, 'typing:update');
      aliceSocket.emit('typing:start', { conversationId: directId });
      const typing = await typingPromise;
      expect(typing).toMatchObject({ conversationId: directId, userId: alice.user.id, isTyping: true });

      const messagePromise = waitForEvent(bobSocket, 'message:new');
      const sent = await alice.post(`/api/conversations/${directId}/messages`, { content: 'Realtime hello' });
      expect(sent.status).toBe(201);
      const received = await messagePromise;
      expect(received.id).toBe(sent.body.message.id);
      expect(received.content).toBe('Realtime hello');

      const readPromise = waitForEvent(aliceSocket, 'conversation:read');
      const read = await bob.post(`/api/conversations/${directId}/read`);
      expect(read.status).toBe(200);
      const readEvent = await readPromise;
      expect(readEvent).toMatchObject({ conversationId: directId, userId: bob.user.id });

      // Call signaling: ring, accept, then hang up.
      const incomingPromise = waitForEvent(bobSocket, 'call:incoming');
      const startAck: any = await new Promise((resolve) => aliceSocket!.emit('call:start', { conversationId: directId, type: 'VOICE' }, resolve));
      expect(startAck.ok).toBe(true);
      const incoming = await incomingPromise;
      expect(incoming.callId).toBe(startAck.callId);
      expect(incoming.conversationId).toBe(directId);
      expect(incoming.initiator.id).toBe(alice.user.id);

      const peerJoinedPromise = waitForEvent(aliceSocket, 'call:peer-joined');
      const acceptAck: any = await new Promise((resolve) => bobSocket!.emit('call:accept', { callId: startAck.callId }, resolve));
      expect(acceptAck.ok).toBe(true);
      expect(acceptAck.peers.map((p: any) => p.id)).toContain(alice.user.id);
      const peerJoined = await peerJoinedPromise;
      expect(peerJoined.peer.id).toBe(bob.user.id);

      const endedPromise = waitForEvent(bobSocket, 'call:ended');
      const leaveAck: any = await new Promise((resolve) => aliceSocket!.emit('call:leave', { callId: startAck.callId }, resolve));
      expect(leaveAck.ok).toBe(true);
      const ended = await endedPromise;
      expect(ended).toMatchObject({ callId: startAck.callId, reason: 'ended', status: 'ENDED' });

      const history = await bob.get('/api/calls');
      expect(history.status).toBe(200);
      const call = history.body.calls.find((c: any) => c.id === startAck.callId);
      expect(call).toBeTruthy();
      expect(call).toMatchObject({ type: 'VOICE', status: 'ENDED', direction: 'incoming' });
    } finally {
      aliceSocket?.close();
      bobSocket?.close();
      await new Promise<void>((resolve) => io.close(() => resolve()));
    }
  });
});
