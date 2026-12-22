import type { Socket } from 'socket.io-client';
import { useAppStore } from '@/store/useAppStore';
import { openSocket, closeSocket } from './socketClient';
import { callManager } from './callManager';
import { playChime, showInAppNotification } from './notify';

function previewForNotification(message: any): string {
  if (message.deletedAt) return 'Message deleted';
  if (message.content && message.content.trim()) {
    const text = message.content.replace(/\s+/g, ' ').trim();
    return text.length > 120 ? `${text.slice(0, 117)}…` : text;
  }
  const first = message.attachments?.[0];
  if (!first) return 'New message';
  if (first.kind === 'IMAGE') return 'Sent a photo';
  if (first.kind === 'VIDEO') return 'Sent a video';
  if (first.kind === 'AUDIO') return 'Sent an audio clip';
  return `Sent ${first.fileName || 'a file'}`;
}

export function startSocketBridge(): () => void {
  const socket: Socket = openSocket();
  callManager.attach(socket);
  let connectedOnce = false;

  const refreshAfterReconnect = () => {
    const state = useAppStore.getState();
    void state.refreshMe().then(() => {
      const fresh = useAppStore.getState();
      if (!fresh.user) return;
      void fresh.loadInitialData();
      if (fresh.activeId) void fresh.loadMessages(fresh.activeId, { replace: true });
    });
  };

  const onConnect = () => {
    if (connectedOnce) refreshAfterReconnect();
    connectedOnce = true;
  };

  const onConnectError = (err: Error) => {
    if (String(err?.message || '').toUpperCase().includes('UNAUTHORIZED')) {
      void useAppStore.getState().refreshMe();
    }
  };

  const onMessageNew = (message: any) => {
    const state = useAppStore.getState();
    const user = state.user;
    if (!user) return;
    const conversation = state.conversations.find((c) => c.id === message.conversationId);
    const isOwn = message.senderId === user.id;
    const isActiveVisible = state.activeId === message.conversationId && document.visibilityState === 'visible';
    const shouldNotify = !isOwn && message.type !== 'SYSTEM' && !conversation?.isMuted && !isActiveVisible;
    state.receiveMessage(message);
    if (shouldNotify) {
      if (state.settings?.notificationSound !== false) playChime('message');
      if (state.settings?.browserNotifications) {
        const title = conversation?.type === 'GROUP' ? `${message.sender?.name || 'Someone'} in ${conversation.name}` : message.sender?.name || 'New message';
        showInAppNotification(title, previewForNotification(message), {
          kind: 'message',
          conversationId: message.conversationId,
          messageId: message.id,
        });
      }
    }
  };

  const onMessageUpdated = (message: any) => useAppStore.getState().receiveMessageUpdate(message);
  const onMessageDeleted = (payload: any) => useAppStore.getState().receiveMessageDeleted(payload);
  const onMessageReceipts = (payload: any) => useAppStore.getState().receiveReceipts(payload);
  const onMessageReactions = (payload: any) => useAppStore.getState().receiveReactions(payload);
  const onTyping = (payload: any) => useAppStore.getState().handleTyping(payload);
  const onPresence = (payload: any) => useAppStore.getState().applyPresence(payload);

  const onConversationNew = () => {
    void useAppStore.getState().loadConversations();
  };
  const onConversationRemoved = (payload: any) => {
    const state = useAppStore.getState();
    state.removeConversationLocal(payload.conversationId);
    state.toast('You’re no longer a member of that conversation.', 'info');
  };
  const onConversationSettings = (payload: any) => {
    useAppStore.setState((s) => ({
      conversations: s.conversations.map((c) =>
        c.id === payload.conversationId ? { ...c, isPinned: payload.isPinned, isMuted: payload.isMuted } : c,
      ),
    }));
  };
  const onGroupUpdated = (payload: any) => {
    if (payload?.conversationId) void useAppStore.getState().refreshConversation(payload.conversationId);
  };
  const onMemberChanged = (payload: any) => {
    if (payload?.conversationId) void useAppStore.getState().refreshConversation(payload.conversationId);
  };
  const onContactsUpdate = () => {
    const state = useAppStore.getState();
    void state.loadContacts(true);
    void state.loadRequests();
  };
  const onFriendRequestUpdate = () => {
    const state = useAppStore.getState();
    void state.loadRequests();
    void state.loadContacts(true);
  };
  const onUserUpdated = (payload: any) => useAppStore.getState().applyUserUpdate(payload);
  const onBlockUpdate = (payload: any) => useAppStore.getState().applyBlockUpdate(payload);

  const onNotificationNew = (notification: any) => {
    const state = useAppStore.getState();
    state.receiveNotification(notification);
    const isMessageType = ['MESSAGE', 'MENTION'].includes(notification.type);
    if (!isMessageType) {
      if (state.settings?.notificationSound !== false) playChime('message');
      if (state.settings?.browserNotifications) {
        showInAppNotification(notification.title, notification.body, notification.data || {});
      }
    }
  };

  const onNotificationsRead = (payload: any) => {
    useAppStore.setState((s) => {
      if (payload?.all) {
        return {
          notifications: s.notifications.map((n) => ({ ...n, readAt: n.readAt || new Date().toISOString() })),
          notificationsUnread: 0,
        };
      }
      if (payload?.id) {
        return {
          notifications: s.notifications.map((n) => (n.id === payload.id ? { ...n, readAt: n.readAt || new Date().toISOString() } : n)),
          notificationsUnread: Math.max(0, s.notificationsUnread - (s.notifications.find((n) => n.id === payload.id && !n.readAt) ? 1 : 0)),
        };
      }
      return {};
    });
  };

  const onAuthRefresh = () => {
    void useAppStore.getState().refreshMe();
  };

  const onAdminRefresh = (payload: any) => {
    window.dispatchEvent(new CustomEvent('veyra:admin-refresh', { detail: payload }));
  };

  socket.on('connect', onConnect);
  socket.on('connect_error', onConnectError);
  socket.on('message:new', onMessageNew);
  socket.on('message:updated', onMessageUpdated);
  socket.on('message:deleted', onMessageDeleted);
  socket.on('message:receipts', onMessageReceipts);
  socket.on('message:reactions', onMessageReactions);
  socket.on('typing:update', onTyping);
  socket.on('presence:update', onPresence);
  socket.on('conversation:new', onConversationNew);
  socket.on('conversation:removed', onConversationRemoved);
  socket.on('conversation:settings', onConversationSettings);
  socket.on('group:updated', onGroupUpdated);
  socket.on('conversation:member_joined', onMemberChanged);
  socket.on('conversation:member_left', onMemberChanged);
  socket.on('contacts:update', onContactsUpdate);
  socket.on('friend:request', onFriendRequestUpdate);
  socket.on('friend:request:update', onFriendRequestUpdate);
  socket.on('user:updated', onUserUpdated);
  socket.on('block:update', onBlockUpdate);
  socket.on('notification:new', onNotificationNew);
  socket.on('notifications:read', onNotificationsRead);
  socket.on('auth:refresh', onAuthRefresh);
  socket.on('admin:refresh', onAdminRefresh);

  return () => {
    socket.off('connect', onConnect);
    socket.off('connect_error', onConnectError);
    socket.off('message:new', onMessageNew);
    socket.off('message:updated', onMessageUpdated);
    socket.off('message:deleted', onMessageDeleted);
    socket.off('message:receipts', onMessageReceipts);
    socket.off('message:reactions', onMessageReactions);
    socket.off('typing:update', onTyping);
    socket.off('presence:update', onPresence);
    socket.off('conversation:new', onConversationNew);
    socket.off('conversation:removed', onConversationRemoved);
    socket.off('conversation:settings', onConversationSettings);
    socket.off('group:updated', onGroupUpdated);
    socket.off('conversation:member_joined', onMemberChanged);
    socket.off('conversation:member_left', onMemberChanged);
    socket.off('contacts:update', onContactsUpdate);
    socket.off('friend:request', onFriendRequestUpdate);
    socket.off('friend:request:update', onFriendRequestUpdate);
    socket.off('user:updated', onUserUpdated);
    socket.off('block:update', onBlockUpdate);
    socket.off('notification:new', onNotificationNew);
    socket.off('notifications:read', onNotificationsRead);
    socket.off('auth:refresh', onAuthRefresh);
    socket.off('admin:refresh', onAdminRefresh);
    callManager.detach();
    closeSocket();
  };
}
