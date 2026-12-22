"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.serializeNotification = serializeNotification;
exports.sendWebPush = sendWebPush;
exports.createNotification = createNotification;
const web_push_1 = __importDefault(require("web-push"));
const config_1 = require("../config");
const prisma_1 = require("./prisma");
const realtime_1 = require("./realtime");
let vapidReady = false;
function ensureVapid() {
    if (vapidReady || !(0, config_1.pushConfigured)())
        return (0, config_1.pushConfigured)();
    web_push_1.default.setVapidDetails(config_1.config.vapid.subject, config_1.config.vapid.publicKey, config_1.config.vapid.privateKey);
    vapidReady = true;
    return true;
}
function serializeNotification(n) {
    return {
        id: n.id,
        type: n.type,
        title: n.title,
        body: n.body,
        data: (n.data ?? null),
        readAt: n.readAt,
        createdAt: n.createdAt,
    };
}
function preferenceAllows(type, settings) {
    if (!settings)
        return true;
    switch (type) {
        case 'MESSAGE':
        case 'MISSED_CALL':
            return settings.messageNotifications;
        case 'MENTION':
            return settings.mentionNotifications;
        case 'FRIEND_REQUEST':
        case 'FRIEND_ACCEPTED':
            return settings.friendRequestNotifications;
        case 'GROUP_INVITE':
        case 'ADDED_TO_GROUP':
            return settings.groupNotifications;
        default:
            return true;
    }
}
async function sendWebPush(userId, payload) {
    if (!ensureVapid())
        return;
    const subscriptions = await prisma_1.prisma.pushSubscription.findMany({ where: { userId } });
    if (subscriptions.length === 0)
        return;
    const body = JSON.stringify(payload);
    await Promise.all(subscriptions.map(async (sub) => {
        try {
            await web_push_1.default.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, body, { TTL: 60 * 60 * 24 });
        }
        catch (err) {
            const status = err.statusCode;
            if (status === 404 || status === 410) {
                await prisma_1.prisma.pushSubscription.delete({ where: { id: sub.id } }).catch(() => { });
            }
            else {
                console.warn('[push] delivery failed:', status || err.message);
            }
        }
    }));
}
async function createNotification(input) {
    const settings = await prisma_1.prisma.userSettings.findUnique({ where: { userId: input.userId } });
    if (!input.skipPreferences && !preferenceAllows(input.type, settings))
        return null;
    let notification;
    try {
        notification = await prisma_1.prisma.notification.create({
            data: {
                userId: input.userId,
                type: input.type,
                title: input.title.slice(0, 140),
                body: input.body.slice(0, 500),
                data: input.data,
            },
        });
    }
    catch (err) {
        console.error('[notification] create failed', err);
        return null;
    }
    (0, realtime_1.emitToUser)(input.userId, 'notification:new', serializeNotification(notification));
    if (input.push !== false && settings?.browserNotifications) {
        void sendWebPush(input.userId, {
            title: notification.title,
            body: notification.body,
            data: notification.data,
            tag: notification.id,
        });
    }
    return notification;
}
//# sourceMappingURL=notifications.js.map