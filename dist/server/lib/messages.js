"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.normalizeContent = normalizeContent;
exports.getConversationWithMembership = getConversationWithMembership;
exports.assertCanMessageUser = assertCanMessageUser;
exports.assertCanSendToConversation = assertCanSendToConversation;
exports.markDeliveredForUser = markDeliveredForUser;
exports.markConversationRead = markConversationRead;
exports.createMessage = createMessage;
exports.createSystemMessage = createSystemMessage;
exports.editMessage = editMessage;
exports.deleteMessage = deleteMessage;
exports.toggleReaction = toggleReaction;
exports.setMessagePinned = setMessagePinned;
exports.forwardMessage = forwardMessage;
exports.listMessages = listMessages;
exports.listPinnedMessages = listPinnedMessages;
exports.listConversationMedia = listConversationMedia;
exports.searchMessages = searchMessages;
exports.createDirectConversation = createDirectConversation;
exports.serializeOutgoingForUser = serializeOutgoingForUser;
exports.senderBasic = senderBasic;
const prisma_1 = require("./prisma");
const http_1 = require("./http");
const serialize_1 = require("./serialize");
const realtime_1 = require("./realtime");
const notifications_1 = require("./notifications");
/* eslint-disable @typescript-eslint/no-explicit-any */
const MAX_CONTENT_LENGTH = 4000;
const MAX_ATTACHMENTS = 10;
const PREVIEW_FALLBACK = {
    IMAGE: 'Photo',
    VIDEO: 'Video',
    AUDIO: 'Voice message',
    DOCUMENT: 'File',
};
function normalizeContent(raw) {
    if (typeof raw !== 'string')
        return null;
    const cleaned = raw.replace(/\r\n/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
    if (!cleaned)
        return null;
    if (cleaned.length > MAX_CONTENT_LENGTH) {
        throw new http_1.ApiError(422, 'MESSAGE_TOO_LONG', `Messages can be up to ${MAX_CONTENT_LENGTH} characters long.`);
    }
    return cleaned;
}
async function getConversationWithMembership(conversationId, userId) {
    const conversation = await prisma_1.prisma.conversation.findUnique({
        where: { id: conversationId },
        include: {
            participants: { include: { user: { include: { settings: true } } } },
            group: true,
        },
    });
    if (!conversation || !conversation.participants.some((p) => p.userId === userId)) {
        throw new http_1.ApiError(404, 'CONVERSATION_NOT_FOUND', 'Conversation not found.');
    }
    return conversation;
}
async function assertCanMessageUser(senderId, recipientId) {
    if (senderId === recipientId)
        return;
    const [recipient, blockedEither, contact] = await Promise.all([
        prisma_1.prisma.user.findUnique({ where: { id: recipientId }, include: { settings: true } }),
        prisma_1.prisma.blockedUser.findFirst({
            where: {
                OR: [
                    { blockerId: senderId, blockedId: recipientId },
                    { blockerId: recipientId, blockedId: senderId },
                ],
            },
        }),
        prisma_1.prisma.contact.findUnique({ where: { ownerId_contactId: { ownerId: senderId, contactId: recipientId } } }),
    ]);
    if (!recipient || recipient.status !== 'ACTIVE') {
        throw new http_1.ApiError(403, 'RECIPIENT_UNAVAILABLE', 'This person can’t receive messages right now.');
    }
    if (blockedEither) {
        if (blockedEither.blockerId === senderId) {
            throw new http_1.ApiError(403, 'YOU_BLOCKED_USER', 'Unblock this person to send messages.');
        }
        throw new http_1.ApiError(403, 'BLOCKED', 'You can’t message this person.');
    }
    if (recipient.settings?.whoCanMessage === 'CONTACTS' && !contact) {
        throw new http_1.ApiError(403, 'NOT_CONTACTS', 'You can only message people who are in your contacts.');
    }
}
async function assertCanSendToConversation(conversation, senderId) {
    const senderParticipant = conversation.participants.find((p) => p.userId === senderId);
    if (!senderParticipant)
        throw new http_1.ApiError(404, 'CONVERSATION_NOT_FOUND', 'Conversation not found.');
    if (conversation.type === 'DIRECT') {
        const other = conversation.participants.find((p) => p.userId !== senderId);
        if (other)
            await assertCanMessageUser(senderId, other.userId);
    }
    return senderParticipant;
}
function messagePreview(content, attachments) {
    if (content)
        return content.length > 140 ? `${content.slice(0, 137)}…` : content;
    const first = attachments[0];
    if (!first)
        return 'New message';
    if (first.kind === 'DOCUMENT')
        return first.fileName;
    return PREVIEW_FALLBACK[first.kind] || 'Attachment';
}
function extractMentionedUsernames(content) {
    const names = new Set();
    const regex = /(?:^|[^\w@])@([a-zA-Z0-9_]{3,30})/g;
    let match;
    while ((match = regex.exec(content)) !== null)
        names.add(match[1].toLowerCase());
    return Array.from(names);
}
async function fetchFullMessage(messageId) {
    const message = await prisma_1.prisma.message.findUnique({ where: { id: messageId }, include: serialize_1.MESSAGE_INCLUDE });
    if (!message)
        throw new http_1.ApiError(404, 'MESSAGE_NOT_FOUND', 'Message not found.');
    return message;
}
async function emitReceiptUpdate(messageId, conversationId) {
    const receipts = await prisma_1.prisma.messageReceipt.findMany({
        where: { messageId },
        select: { deliveredAt: true, readAt: true },
    });
    const summary = (0, serialize_1.summarizeReceipts)(receipts);
    (0, realtime_1.emitToConversation)(conversationId, 'message:receipts', {
        messageId,
        conversationId,
        receipts: summary,
        status: (0, serialize_1.deliveryStatus)(summary),
    });
}
/** Mark all pending receipts for a user (optionally within one conversation) as delivered. */
async function markDeliveredForUser(userId, conversationId) {
    try {
        const receipts = await prisma_1.prisma.messageReceipt.findMany({
            where: {
                userId,
                deliveredAt: null,
                message: {
                    ...(conversationId ? { conversationId } : {}),
                    conversation: { participants: { some: { userId } } },
                },
            },
            select: { id: true, messageId: true, message: { select: { conversationId: true } } },
            take: 500,
        });
        if (receipts.length === 0)
            return;
        await prisma_1.prisma.messageReceipt.updateMany({
            where: { id: { in: receipts.map((r) => r.id) } },
            data: { deliveredAt: new Date() },
        });
        const seen = new Set();
        for (const receipt of receipts) {
            if (seen.has(receipt.messageId))
                continue;
            seen.add(receipt.messageId);
            await emitReceiptUpdate(receipt.messageId, receipt.message.conversationId);
        }
    }
    catch (err) {
        console.error('[delivery] failed to mark receipts delivered', err);
    }
}
async function markConversationRead(conversationId, userId) {
    await getConversationWithMembership(conversationId, userId);
    const now = new Date();
    const settings = await prisma_1.prisma.userSettings.findUnique({ where: { userId } });
    const shareReceipts = settings?.readReceipts !== false;
    await prisma_1.prisma.conversationParticipant.update({
        where: { conversationId_userId: { conversationId, userId } },
        data: { unreadCount: 0, lastReadAt: now },
    });
    if (shareReceipts) {
        const receipts = await prisma_1.prisma.messageReceipt.findMany({
            where: {
                userId,
                readAt: null,
                message: { conversationId, deletedAt: null, senderId: { not: userId } },
            },
            select: { id: true, messageId: true },
            take: 1000,
        });
        if (receipts.length > 0) {
            await prisma_1.prisma.messageReceipt.updateMany({
                where: { id: { in: receipts.map((r) => r.id) } },
                data: { readAt: now, deliveredAt: now },
            });
            const messageIds = Array.from(new Set(receipts.map((r) => r.messageId)));
            for (const messageId of messageIds)
                await emitReceiptUpdate(messageId, conversationId);
        }
        (0, realtime_1.emitToConversation)(conversationId, 'conversation:read', { conversationId, userId, readAt: now });
    }
    else {
        (0, realtime_1.emitToUser)(userId, 'conversation:read', { conversationId, userId, readAt: now });
    }
    return { conversationId, readAt: now };
}
async function createMessage(input) {
    const conversation = await getConversationWithMembership(input.conversationId, input.senderId);
    await assertCanSendToConversation(conversation, input.senderId);
    if (input.clientMessageId) {
        const existing = await prisma_1.prisma.message.findUnique({
            where: { senderId_clientMessageId: { senderId: input.senderId, clientMessageId: input.clientMessageId } },
            include: serialize_1.MESSAGE_INCLUDE,
        });
        if (existing) {
            return { message: (0, serialize_1.serializeMessage)(existing), conversation, deduplicated: true };
        }
    }
    const content = normalizeContent(input.content);
    const attachmentIds = Array.from(new Set(input.attachmentIds || []));
    if (!content && attachmentIds.length === 0) {
        throw new http_1.ApiError(422, 'EMPTY_MESSAGE', 'Write a message or attach a file first.');
    }
    if (attachmentIds.length > MAX_ATTACHMENTS) {
        throw new http_1.ApiError(422, 'TOO_MANY_ATTACHMENTS', `You can attach up to ${MAX_ATTACHMENTS} files to one message.`);
    }
    if (input.replyToId) {
        const replyTarget = await prisma_1.prisma.message.findFirst({
            where: { id: input.replyToId, conversationId: input.conversationId },
            select: { id: true, deletedAt: true },
        });
        if (!replyTarget || replyTarget.deletedAt) {
            throw new http_1.ApiError(422, 'INVALID_REPLY', 'The message you’re replying to is no longer available.');
        }
    }
    const files = attachmentIds.length
        ? await prisma_1.prisma.fileAsset.findMany({ where: { id: { in: attachmentIds } } })
        : [];
    if (files.length !== attachmentIds.length) {
        throw new http_1.ApiError(422, 'INVALID_ATTACHMENT', 'One or more attachments could not be found. Please upload them again.');
    }
    for (const file of files) {
        if (file.purpose !== 'ATTACHMENT' || file.status !== 'READY') {
            throw new http_1.ApiError(422, 'INVALID_ATTACHMENT', 'One or more attachments are not ready to send.');
        }
        if (!input.allowReusedAttachments && file.ownerId !== input.senderId) {
            throw new http_1.ApiError(403, 'INVALID_ATTACHMENT', 'You can only send files you uploaded.');
        }
    }
    if (!input.allowReusedAttachments && files.length) {
        const used = await prisma_1.prisma.attachment.findFirst({ where: { fileId: { in: attachmentIds } }, select: { id: true } });
        if (used)
            throw new http_1.ApiError(422, 'ATTACHMENT_ALREADY_USED', 'That upload has already been sent.');
    }
    const fileMap = new Map(files.map((f) => [f.id, f]));
    const orderedFiles = attachmentIds.map((id) => fileMap.get(id)).filter(Boolean);
    const recipientIds = conversation.participants.filter((p) => p.userId !== input.senderId).map((p) => p.userId);
    const now = new Date();
    const created = await prisma_1.prisma.$transaction(async (tx) => {
        const message = await tx.message.create({
            data: {
                conversationId: input.conversationId,
                senderId: input.senderId,
                type: 'TEXT',
                content,
                clientMessageId: input.clientMessageId || null,
                replyToId: input.replyToId || null,
                forwardedFromId: input.forwardedFromId || null,
                createdAt: now,
                attachments: {
                    create: orderedFiles.map((file, index) => ({
                        fileId: file.id,
                        kind: file.extension && ['jpg', 'jpeg', 'png', 'gif', 'webp'].includes(file.extension)
                            ? 'IMAGE'
                            : ['mp4', 'mov', 'webm'].includes(file.extension)
                                ? 'VIDEO'
                                : ['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac', 'opus'].includes(file.extension)
                                    ? 'AUDIO'
                                    : 'DOCUMENT',
                        fileName: file.originalName,
                        mimeType: file.mimeType,
                        size: file.size,
                        sortOrder: index,
                    })),
                },
                receipts: {
                    create: recipientIds.map((userId) => ({ userId })),
                },
            },
            include: serialize_1.MESSAGE_INCLUDE,
        });
        if (recipientIds.length > 0) {
            await tx.conversationParticipant.updateMany({
                where: { conversationId: input.conversationId, userId: { in: recipientIds } },
                data: { unreadCount: { increment: 1 } },
            });
        }
        await tx.conversation.update({ where: { id: input.conversationId }, data: { lastMessageAt: now } });
        return message;
    });
    // Mark receipts delivered immediately for recipients who currently have a live socket.
    const onlineFlags = await Promise.all(recipientIds.map(async (id) => ((await (0, realtime_1.isUserOnline)(id)) ? id : null)));
    const onlineIds = onlineFlags.filter((id) => Boolean(id));
    if (onlineIds.length > 0) {
        await prisma_1.prisma.messageReceipt.updateMany({
            where: { messageId: created.id, userId: { in: onlineIds }, deliveredAt: null },
            data: { deliveredAt: now },
        });
    }
    const full = await fetchFullMessage(created.id);
    const serialized = (0, serialize_1.serializeMessage)(full);
    (0, realtime_1.emitToConversation)(input.conversationId, 'message:new', serialized);
    await dispatchMessageNotifications({
        conversation,
        senderId: input.senderId,
        message: serialized,
        recipientIds,
    });
    return { message: serialized, conversation, deduplicated: false };
}
async function dispatchMessageNotifications(input) {
    const { conversation, senderId, message, recipientIds } = input;
    if (recipientIds.length === 0)
        return;
    const sender = conversation.participants.find((p) => p.userId === senderId)?.user;
    if (!sender)
        return;
    const mentionedUsernames = new Set(extractMentionedUsernames(message.content || ''));
    const mentionedIds = new Set(conversation.participants
        .filter((p) => p.userId !== senderId && mentionedUsernames.has(p.user.username.toLowerCase()))
        .map((p) => p.userId));
    const preview = messagePreview(message.content, message.attachments);
    const isGroup = conversation.type === 'GROUP';
    const groupName = conversation.group?.name || 'Group';
    await Promise.allSettled(recipientIds.map(async (userId) => {
        const participant = conversation.participants.find((p) => p.userId === userId);
        if (participant?.isMuted)
            return;
        const isMention = mentionedIds.has(userId);
        const title = isMention
            ? `${sender.name} mentioned you${isGroup ? ` in ${groupName}` : ''}`
            : isGroup
                ? `${sender.name} in ${groupName}`
                : sender.name;
        await (0, notifications_1.createNotification)({
            userId,
            type: isMention ? 'MENTION' : 'MESSAGE',
            title,
            body: preview,
            data: {
                kind: 'message',
                conversationId: conversation.id,
                messageId: message.id,
                senderId,
                senderName: sender.name,
                senderAvatarUrl: sender.avatarFileId ? `/api/files/${sender.avatarFileId}` : null,
            },
        });
    }));
}
async function createSystemMessage(conversationId, actorId, content) {
    const now = new Date();
    const created = await prisma_1.prisma.$transaction(async (tx) => {
        const message = await tx.message.create({
            data: { conversationId, senderId: actorId, type: 'SYSTEM', content: content.slice(0, 500), createdAt: now },
            include: serialize_1.MESSAGE_INCLUDE,
        });
        await tx.conversation.update({ where: { id: conversationId }, data: { lastMessageAt: now } });
        return message;
    });
    const serialized = (0, serialize_1.serializeMessage)(created);
    (0, realtime_1.emitToConversation)(conversationId, 'message:new', serialized);
    return serialized;
}
async function editMessage(messageId, userId, rawContent) {
    const existing = await prisma_1.prisma.message.findUnique({ where: { id: messageId }, include: { attachments: true } });
    if (!existing)
        throw new http_1.ApiError(404, 'MESSAGE_NOT_FOUND', 'Message not found.');
    await getConversationWithMembership(existing.conversationId, userId);
    if (existing.senderId !== userId)
        throw new http_1.ApiError(403, 'FORBIDDEN', 'You can only edit your own messages.');
    if (existing.deletedAt)
        throw new http_1.ApiError(409, 'MESSAGE_DELETED', 'Deleted messages can’t be edited.');
    if (existing.type !== 'TEXT')
        throw new http_1.ApiError(422, 'NOT_EDITABLE', 'This message can’t be edited.');
    const content = normalizeContent(rawContent);
    if (!content)
        throw new http_1.ApiError(422, 'EMPTY_MESSAGE', 'A message needs some text.');
    const updated = await prisma_1.prisma.message.update({
        where: { id: messageId },
        data: { content, editedAt: new Date() },
        include: serialize_1.MESSAGE_INCLUDE,
    });
    const serialized = (0, serialize_1.serializeMessage)(updated);
    (0, realtime_1.emitToConversation)(existing.conversationId, 'message:updated', serialized);
    return serialized;
}
async function deleteMessage(messageId, userId) {
    const existing = await prisma_1.prisma.message.findUnique({ where: { id: messageId } });
    if (!existing)
        throw new http_1.ApiError(404, 'MESSAGE_NOT_FOUND', 'Message not found.');
    await getConversationWithMembership(existing.conversationId, userId);
    if (existing.senderId !== userId)
        throw new http_1.ApiError(403, 'FORBIDDEN', 'You can only delete your own messages.');
    if (existing.deletedAt) {
        const already = await fetchFullMessage(messageId);
        return (0, serialize_1.serializeMessage)(already);
    }
    const now = new Date();
    await prisma_1.prisma.$transaction([
        prisma_1.prisma.reaction.deleteMany({ where: { messageId } }),
        prisma_1.prisma.message.update({
            where: { id: messageId },
            data: { deletedAt: now, content: null, pinnedAt: null, pinnedById: null },
        }),
    ]);
    const full = await fetchFullMessage(messageId);
    const serialized = (0, serialize_1.serializeMessage)(full);
    (0, realtime_1.emitToConversation)(existing.conversationId, 'message:deleted', {
        messageId,
        conversationId: existing.conversationId,
        deletedAt: now,
        message: serialized,
    });
    return serialized;
}
async function toggleReaction(messageId, userId, rawEmoji) {
    const emoji = String(rawEmoji || '').trim();
    if (!emoji || emoji.length > 16)
        throw new http_1.ApiError(422, 'INVALID_EMOJI', 'That reaction isn’t supported.');
    const message = await prisma_1.prisma.message.findUnique({ where: { id: messageId } });
    if (!message)
        throw new http_1.ApiError(404, 'MESSAGE_NOT_FOUND', 'Message not found.');
    await getConversationWithMembership(message.conversationId, userId);
    if (message.deletedAt)
        throw new http_1.ApiError(409, 'MESSAGE_DELETED', 'Deleted messages can’t be reacted to.');
    const existing = await prisma_1.prisma.reaction.findUnique({
        where: { messageId_userId_emoji: { messageId, userId, emoji } },
    });
    if (existing) {
        await prisma_1.prisma.reaction.delete({ where: { id: existing.id } });
    }
    else {
        const distinct = await prisma_1.prisma.reaction.findMany({
            where: { messageId },
            distinct: ['emoji'],
            select: { emoji: true },
        });
        if (!distinct.some((r) => r.emoji === emoji) && distinct.length >= 20) {
            throw new http_1.ApiError(422, 'TOO_MANY_REACTIONS', 'This message already has the maximum number of different reactions.');
        }
        await prisma_1.prisma.reaction.create({ data: { messageId, userId, emoji } }).catch(() => { });
    }
    const reactions = await prisma_1.prisma.reaction.findMany({ where: { messageId }, select: { emoji: true, userId: true } });
    const map = new Map();
    for (const r of reactions) {
        const entry = map.get(r.emoji) || { emoji: r.emoji, count: 0, userIds: [] };
        entry.count += 1;
        entry.userIds.push(r.userId);
        map.set(r.emoji, entry);
    }
    const payload = { messageId, conversationId: message.conversationId, reactions: Array.from(map.values()) };
    (0, realtime_1.emitToConversation)(message.conversationId, 'message:reactions', payload);
    return payload;
}
async function setMessagePinned(messageId, userId, pinned) {
    const message = await prisma_1.prisma.message.findUnique({ where: { id: messageId } });
    if (!message)
        throw new http_1.ApiError(404, 'MESSAGE_NOT_FOUND', 'Message not found.');
    await getConversationWithMembership(message.conversationId, userId);
    if (pinned && message.deletedAt)
        throw new http_1.ApiError(409, 'MESSAGE_DELETED', 'Deleted messages can’t be pinned.');
    const updated = await prisma_1.prisma.message.update({
        where: { id: messageId },
        data: pinned ? { pinnedAt: new Date(), pinnedById: userId } : { pinnedAt: null, pinnedById: null },
        include: serialize_1.MESSAGE_INCLUDE,
    });
    const serialized = (0, serialize_1.serializeMessage)(updated);
    (0, realtime_1.emitToConversation)(message.conversationId, 'message:updated', serialized);
    return serialized;
}
async function forwardMessage(messageId, userId, conversationIds) {
    const uniqueTargets = Array.from(new Set(conversationIds || [])).slice(0, 10);
    if (uniqueTargets.length === 0)
        throw new http_1.ApiError(422, 'NO_TARGETS', 'Choose at least one conversation to forward to.');
    const source = await prisma_1.prisma.message.findUnique({
        where: { id: messageId },
        include: { attachments: true },
    });
    if (!source)
        throw new http_1.ApiError(404, 'MESSAGE_NOT_FOUND', 'Message not found.');
    await getConversationWithMembership(source.conversationId, userId);
    if (source.deletedAt || source.type === 'SYSTEM') {
        throw new http_1.ApiError(409, 'NOT_FORWARDABLE', 'This message can’t be forwarded.');
    }
    if (!source.content && source.attachments.length === 0) {
        throw new http_1.ApiError(409, 'NOT_FORWARDABLE', 'This message has nothing to forward.');
    }
    const results = [];
    for (const targetId of uniqueTargets) {
        const result = await createMessage({
            conversationId: targetId,
            senderId: userId,
            content: source.content,
            attachmentIds: source.attachments.map((a) => a.fileId),
            forwardedFromId: source.id,
            allowReusedAttachments: true,
        });
        results.push(result.message);
    }
    return results;
}
function buildMessageInclude() {
    return serialize_1.MESSAGE_INCLUDE;
}
async function listMessages(conversationId, userId, options) {
    await getConversationWithMembership(conversationId, userId);
    const limit = Math.min(80, Math.max(1, options.limit ?? 40));
    if (options.around) {
        const target = await prisma_1.prisma.message.findFirst({ where: { id: options.around, conversationId } });
        if (!target)
            throw new http_1.ApiError(404, 'MESSAGE_NOT_FOUND', 'Message not found.');
        const half = Math.min(30, Math.max(10, Math.floor(limit / 2)));
        const [before, after] = await Promise.all([
            prisma_1.prisma.message.findMany({
                where: {
                    conversationId,
                    OR: [
                        { createdAt: { lt: target.createdAt } },
                        { createdAt: target.createdAt, id: { lt: target.id } },
                    ],
                },
                orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
                take: half + 1,
                include: buildMessageInclude(),
            }),
            prisma_1.prisma.message.findMany({
                where: {
                    conversationId,
                    OR: [
                        { createdAt: { gt: target.createdAt } },
                        { createdAt: target.createdAt, id: { gt: target.id } },
                    ],
                },
                orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
                take: half + 1,
                include: buildMessageInclude(),
            }),
        ]);
        const hasMoreBefore = before.length > half;
        const hasMoreAfter = after.length > half;
        const beforeRows = before.slice(0, half).reverse();
        const afterRows = after.slice(0, half);
        const targetFull = await fetchFullMessage(target.id);
        const messages = [...beforeRows, targetFull, ...afterRows].map(serialize_1.serializeMessage);
        void markDeliveredForUser(userId, conversationId);
        return {
            messages,
            hasMoreBefore,
            hasMoreAfter,
            nextCursor: null,
            aroundId: target.id,
        };
    }
    let cursorFilter = {};
    if (options.before) {
        const cursor = await prisma_1.prisma.message.findFirst({
            where: { id: options.before, conversationId },
            select: { id: true, createdAt: true },
        });
        if (cursor) {
            cursorFilter = {
                OR: [
                    { createdAt: { lt: cursor.createdAt } },
                    { createdAt: cursor.createdAt, id: { lt: cursor.id } },
                ],
            };
        }
    }
    const rows = await prisma_1.prisma.message.findMany({
        where: { conversationId, ...cursorFilter },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit + 1,
        include: buildMessageInclude(),
    });
    const hasMore = rows.length > limit;
    const page = rows.slice(0, limit).reverse();
    const messages = page.map(serialize_1.serializeMessage);
    void markDeliveredForUser(userId, conversationId);
    return {
        messages,
        hasMoreBefore: hasMore,
        hasMoreAfter: false,
        nextCursor: hasMore && messages.length > 0 ? messages[0].id : null,
    };
}
async function listPinnedMessages(conversationId, userId) {
    await getConversationWithMembership(conversationId, userId);
    const rows = await prisma_1.prisma.message.findMany({
        where: { conversationId, pinnedAt: { not: null }, deletedAt: null },
        orderBy: { pinnedAt: 'desc' },
        take: 50,
        include: buildMessageInclude(),
    });
    return rows.map(serialize_1.serializeMessage);
}
async function listConversationMedia(conversationId, userId) {
    await getConversationWithMembership(conversationId, userId);
    const attachments = await prisma_1.prisma.attachment.findMany({
        where: { message: { conversationId, deletedAt: null } },
        orderBy: { createdAt: 'desc' },
        take: 60,
        include: {
            file: true,
            message: { select: { id: true, senderId: true, createdAt: true } },
        },
    });
    return attachments.map((att) => ({
        id: att.id,
        messageId: att.messageId,
        senderId: att.message.senderId,
        kind: att.kind,
        fileName: att.fileName,
        mimeType: att.mimeType,
        size: att.size,
        width: att.file.width,
        height: att.file.height,
        url: `/api/files/${att.fileId}`,
        thumbnailUrl: att.file.thumbnailKey ? `/api/files/${att.fileId}?thumb=1` : null,
        createdAt: att.createdAt,
    }));
}
async function searchMessages(conversationId, userId, query) {
    await getConversationWithMembership(conversationId, userId);
    const q = query.trim();
    if (!q)
        return [];
    const rows = await prisma_1.prisma.message.findMany({
        where: {
            conversationId,
            deletedAt: null,
            type: 'TEXT',
            content: { contains: q, mode: 'insensitive' },
        },
        orderBy: { createdAt: 'desc' },
        take: 50,
        include: { sender: true },
    });
    return rows.map((m) => ({
        id: m.id,
        content: m.content || '',
        senderId: m.senderId,
        senderName: m.sender.name,
        createdAt: m.createdAt,
    }));
}
async function createDirectConversation(userId, targetId) {
    if (userId === targetId)
        throw new http_1.ApiError(422, 'SELF_CONVERSATION', 'You can’t start a conversation with yourself.');
    await assertCanMessageUser(userId, targetId);
    const directKey = [userId, targetId].sort().join(':');
    const existing = await prisma_1.prisma.conversation.findUnique({ where: { directKey } });
    if (existing)
        return existing;
    try {
        return await prisma_1.prisma.conversation.create({
            data: {
                type: 'DIRECT',
                directKey,
                createdById: userId,
                participants: { create: [{ userId }, { userId: targetId }] },
            },
        });
    }
    catch (err) {
        if (err?.code === 'P2002') {
            const again = await prisma_1.prisma.conversation.findUnique({ where: { directKey } });
            if (again)
                return again;
        }
        throw err;
    }
}
function serializeOutgoingForUser(message) {
    return (0, serialize_1.serializeMessage)(message);
}
function senderBasic(user) {
    return (0, serialize_1.basicUser)(user);
}
//# sourceMappingURL=messages.js.map