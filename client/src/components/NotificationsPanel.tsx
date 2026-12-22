import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import {
  AtSign,
  Bell,
  BellOff,
  CheckCheck,
  Flag,
  MessageSquareText,
  Trash2,
  UserCheck,
  UserPlus,
  UsersRound,
  X,
} from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { cn, formatListTime } from '@/lib/utils';
import { EmptyState } from '@/components/ui';

function iconFor(type: string) {
  switch (type) {
    case 'MESSAGE':
      return { Icon: MessageSquareText, tint: 'bg-primary-soft text-primary' };
    case 'MENTION':
      return { Icon: AtSign, tint: 'bg-accent-soft text-accent' };
    case 'FRIEND_REQUEST':
      return { Icon: UserPlus, tint: 'bg-warning-soft text-warning' };
    case 'FRIEND_ACCEPTED':
      return { Icon: UserCheck, tint: 'bg-success-soft text-success' };
    case 'ADDED_TO_GROUP':
    case 'GROUP_INVITE':
      return { Icon: UsersRound, tint: 'bg-primary-soft text-primary' };
    case 'REPORT_UPDATE':
      return { Icon: Flag, tint: 'bg-warning-soft text-warning' };
    default:
      return { Icon: Bell, tint: 'bg-surface3 text-soft' };
  }
}

export default function NotificationsPanel() {
  const open = useAppStore((s) => s.notificationsOpen);
  const setOpen = useAppStore((s) => s.setNotificationsOpen);
  const notifications = useAppStore((s) => s.notifications);
  const unread = useAppStore((s) => s.notificationsUnread);
  const nextCursor = useAppStore((s) => s.notificationsNextCursor);
  const loadMore = useAppStore((s) => s.loadMoreNotifications);
  const markRead = useAppStore((s) => s.markNotificationRead);
  const markAllRead = useAppStore((s) => s.markAllNotificationsRead);
  const remove = useAppStore((s) => s.deleteNotification);
  const navigate = useNavigate();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, setOpen]);

  if (!open) return null;

  const handleClick = (n: (typeof notifications)[number]) => {
    if (!n.readAt) void markRead(n.id);
    const data = n.data || {};
    if (data.conversationId) {
      setOpen(false);
      navigate(`/app/chats/${data.conversationId}`);
    } else if (n.type === 'FRIEND_REQUEST' || n.type === 'FRIEND_ACCEPTED' || data.kind === 'friend' || data.kind === 'invite') {
      setOpen(false);
      navigate('/app/contacts');
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[70] flex justify-end">
      <div className="absolute inset-0 bg-black/35 backdrop-blur-[2px] animate-fade-in" onClick={() => setOpen(false)} aria-hidden="true" />
      <aside
        className="relative flex h-full w-full max-w-[400px] flex-col border-l border-line bg-surface shadow-lift animate-slide-in-right"
        role="dialog"
        aria-modal="true"
        aria-label="Notifications"
      >
        <header className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
          <div className="flex items-center gap-2.5">
            <h2 className="font-display text-lg font-bold tracking-[-0.02em] text-ink">Notifications</h2>
            {unread > 0 && <span className="badge badge-primary">{unread} new</span>}
          </div>
          <div className="flex items-center gap-1">
            {unread > 0 && (
              <button type="button" className="btn-ghost btn-sm" onClick={() => void markAllRead()}>
                <CheckCheck size={14} /> Mark all read
              </button>
            )}
            <button type="button" className="icon-btn" onClick={() => setOpen(false)} aria-label="Close notifications">
              <X size={18} />
            </button>
          </div>
        </header>

        <div className="scroll-thin flex-1 overflow-y-auto">
          {notifications.length === 0 ? (
            <EmptyState
              icon={<BellOff size={26} />}
              title="You’re all caught up"
              description="New messages, friend requests and group invites will show up here."
              className="py-20"
            />
          ) : (
            <ul className="divide-y divide-line">
              {notifications.map((n) => {
                const { Icon, tint } = iconFor(n.type);
                const unreadItem = !n.readAt;
                return (
                  <li key={n.id} className={cn('group relative flex gap-3 px-5 py-3.5 transition hover:bg-surface2/70', unreadItem && 'bg-primary-soft/30')}>
                    <button type="button" onClick={() => handleClick(n)} className="flex flex-1 items-start gap-3 text-left">
                      <span className={cn('mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl', tint)}>
                        <Icon size={18} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-start justify-between gap-2">
                          <span className={cn('text-sm leading-snug', unreadItem ? 'font-bold text-ink' : 'font-semibold text-soft')}>{n.title}</span>
                          {unreadItem && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-primary" aria-label="Unread" />}
                        </span>
                        <span className="mt-0.5 line-clamp-2 block text-sm leading-relaxed text-muted">{n.body}</span>
                        <span className="mt-1 block text-[11px] font-medium text-muted">{formatListTime(n.createdAt)}</span>
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void remove(n.id)}
                      className="icon-btn-sm absolute right-2 top-2 opacity-0 transition group-hover:opacity-100 focus:opacity-100"
                      aria-label="Delete notification"
                      title="Delete"
                    >
                      <Trash2 size={14} />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {nextCursor && notifications.length > 0 && (
            <div className="p-4 text-center">
              <button type="button" className="btn-secondary btn-sm" onClick={() => void loadMore()}>
                Load older notifications
              </button>
            </div>
          )}
        </div>

        <footer className="border-t border-line px-5 py-3 text-center text-xs text-muted">
          Manage what you’re notified about in{' '}
          <button
            type="button"
            className="font-semibold text-primary hover:underline"
            onClick={() => {
              setOpen(false);
              navigate('/app/settings?tab=notifications');
            }}
          >
            notification settings
          </button>
          .
        </footer>
      </aside>
    </div>,
    document.body,
  );
}

export function NotificationsBell({ className }: { className?: string }) {
  const unread = useAppStore((s) => s.notificationsUnread);
  const setOpen = useAppStore((s) => s.setNotificationsOpen);
  return (
    <button type="button" className={cn('relative', className)} onClick={() => setOpen(true)} aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}>
      <Bell size={19} />
      {unread > 0 && (
        <span className="absolute right-1 top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-accent px-1 text-[9px] font-bold text-white ring-2 ring-surface">
          {unread > 99 ? '99+' : unread}
        </span>
      )}
    </button>
  );
}
