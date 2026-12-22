import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  BellOff,
  CheckCheck,
  Image as ImageIcon,
  MessageSquareText,
  Mic,
  Paperclip,
  Pin,
  PinOff,
  Search,
  SquarePen,
  UsersRound,
  Video,
  X,
} from 'lucide-react';
import type { Conversation } from '@/types';
import { useAppStore } from '@/store/useAppStore';
import { cn, formatListTime } from '@/lib/utils';
import { Avatar, EmptyState, Spinner } from '@/components/ui';
import { Popover } from '@/components/Popover';

type Filter = 'all' | 'unread' | 'groups';

interface ConversationListProps {
  activeId: string | null;
  onSelect: (id: string) => void;
  onNewChat: () => void;
  onNewGroup: () => void;
}

function LastMessageIcon({ kind }: { kind: string | null }) {
  if (!kind) return null;
  if (kind === 'IMAGE') return <ImageIcon size={13} className="shrink-0 text-muted" />;
  if (kind === 'VIDEO') return <Video size={13} className="shrink-0 text-muted" />;
  if (kind === 'AUDIO') return <Mic size={13} className="shrink-0 text-muted" />;
  return <Paperclip size={13} className="shrink-0 text-muted" />;
}

export default function ConversationList({ activeId, onSelect, onNewChat, onNewGroup }: ConversationListProps) {
  const conversations = useAppStore((s) => s.conversations);
  const loading = useAppStore((s) => s.conversationsLoading);
  const typing = useAppStore((s) => s.typing);
  const me = useAppStore((s) => s.user);
  const loadConversations = useAppStore((s) => s.loadConversations);
  const updateConversationSettings = useAppStore((s) => s.updateConversationSettings);
  const markReadLocal = useAppStore((s) => s.markReadLocal);

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [menu, setMenu] = useState<{ anchor: HTMLElement; conv: Conversation } | null>(null);
  const loadedOnce = useRef(false);

  useEffect(() => {
    if (loadedOnce.current) return;
    loadedOnce.current = true;
    if (conversations.length === 0) void loadConversations();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return conversations.filter((c) => {
      if (filter === 'unread' && c.unreadCount === 0) return false;
      if (filter === 'groups' && c.type !== 'GROUP') return false;
      if (!q) return true;
      const haystack = `${c.name} ${c.otherUser?.username || ''} ${c.lastMessage?.preview || ''}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [conversations, filter, query]);

  const unreadTotal = useMemo(() => conversations.reduce((sum, c) => sum + (c.unreadCount || 0), 0), [conversations]);

  const typingLabel = (conv: Conversation): string | null => {
    const users = (typing[conv.id] || []).filter((t) => t.userId !== me?.id);
    if (users.length === 0) return null;
    if (conv.type === 'GROUP') {
      return users.length === 1 ? `${users[0].name} is typing…` : `${users[0].name} and ${users.length - 1} more typing…`;
    }
    return 'typing…';
  };

  const filters: { key: Filter; label: string }[] = [
    { key: 'all', label: 'All' },
    { key: 'unread', label: unreadTotal > 0 ? `Unread · ${unreadTotal}` : 'Unread' },
    { key: 'groups', label: 'Groups' },
  ];

  return (
    <div className="flex h-full min-h-0 flex-col bg-surface">
      {/* Header */}
      <div className="flex h-[68px] shrink-0 items-center justify-between gap-2 px-4">
        <div className="min-w-0">
          <h1 className="font-display text-[22px] font-extrabold tracking-[-0.035em] text-ink">Chats</h1>
        </div>
        <div className="flex items-center gap-1">
          <button type="button" className="icon-btn" onClick={onNewGroup} aria-label="New group" title="New group">
            <UsersRound size={20} />
          </button>
          <button
            type="button"
            className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary text-primary-contrast shadow-[0_10px_24px_-12px_var(--primary)] transition hover:bg-primary-strong active:scale-95"
            onClick={onNewChat}
            aria-label="New chat"
            title="New chat"
          >
            <SquarePen size={19} />
          </button>
        </div>
      </div>

      {/* Search + filters */}
      <div className="shrink-0 space-y-2.5 px-4 pb-3">
        <div className="relative">
          <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search conversations…"
            className="input bg-surface2/70 py-2.5 pl-10 pr-9"
            aria-label="Search conversations"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="absolute right-2.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-muted hover:bg-surface3 hover:text-ink"
              aria-label="Clear search"
            >
              <X size={14} />
            </button>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          {filters.map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setFilter(f.key)}
              className={cn(
                'rounded-full px-3 py-1.5 text-xs font-bold transition',
                filter === f.key ? 'bg-primary text-primary-contrast shadow-sm' : 'bg-surface2 text-muted hover:bg-surface3 hover:text-ink',
              )}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* List */}
      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {loading && conversations.length === 0 ? (
          <div className="space-y-1 px-1">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="flex items-center gap-3 px-2 py-2.5">
                <div className="skeleton h-12 w-12 shrink-0 rounded-full" />
                <div className="flex-1 space-y-2">
                  <div className="skeleton h-3.5 w-2/5 rounded-md" />
                  <div className="skeleton h-3 w-3/4 rounded-md" />
                </div>
              </div>
            ))}
          </div>
        ) : conversations.length === 0 ? (
          <EmptyState
            icon={<MessageSquareText size={26} />}
            title="No conversations yet"
            description="Start a chat with a friend or create a group to get the conversation going."
            className="py-14"
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <button type="button" className="btn-primary btn-sm" onClick={onNewChat}>
                  <SquarePen size={14} /> New chat
                </button>
                <button type="button" className="btn-secondary btn-sm" onClick={onNewGroup}>
                  <UsersRound size={14} /> New group
                </button>
              </div>
            }
          />
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center px-4 py-12 text-center">
            <Search size={22} className="text-muted" />
            <p className="mt-2 text-sm font-semibold text-soft">No conversations found</p>
            <p className="mt-1 text-xs text-muted">
              {query.trim() ? `Nothing matches “${query.trim()}”.` : filter === 'unread' ? 'You’re all caught up — no unread chats.' : 'No group conversations yet.'}
            </p>
          </div>
        ) : (
          <ul className="space-y-0.5">
            {filtered.map((conv) => {
              const active = conv.id === activeId;
              const typingText = typingLabel(conv);
              const last = conv.lastMessage;
              const isGroup = conv.type === 'GROUP';
              const prefix = last && last.type === 'TEXT' && !last.deletedAt && last.senderId !== me?.id && isGroup ? `${last.senderName.split(' ')[0]}: ` : last && last.type === 'TEXT' && last.senderId === me?.id ? 'You: ' : '';
              return (
                <li key={conv.id}>
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => onSelect(conv.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelect(conv.id);
                      }
                    }}
                    className={cn(
                      'group relative flex cursor-pointer items-center gap-3 rounded-2xl px-2.5 py-2.5 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-primary/50',
                      active ? 'bg-primary-soft/80' : 'hover:bg-surface2/80',
                    )}
                  >
                    <Avatar
                      name={conv.name}
                      src={isGroup ? conv.avatarUrl : conv.otherUser?.avatarUrl || conv.avatarUrl}
                      size={50}
                      seed={isGroup ? conv.name : conv.otherUser?.username || conv.name}
                      rounded={isGroup ? 'xl' : 'full'}
                      showStatus={!isGroup && Boolean(conv.otherUser)}
                      online={conv.otherUser?.online}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-[14.5px] font-bold tracking-[-0.01em] text-ink">{conv.name}</span>
                        <span
                          className={cn(
                            'ml-auto shrink-0 text-[11px] font-semibold transition group-hover:opacity-0',
                            conv.unreadCount > 0 ? 'text-primary' : 'text-muted',
                          )}
                        >
                          {last ? formatListTime(last.createdAt) : ''}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5">
                        {typingText ? (
                          <span className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-primary">
                            <span className="truncate">{typingText}</span>
                            <span className="typing-dots flex shrink-0 items-center gap-0.5">
                              <span />
                              <span />
                              <span />
                            </span>
                          </span>
                        ) : (
                          <>
                            {last && !last.deletedAt && last.type !== 'SYSTEM' && <LastMessageIcon kind={last.attachmentKind} />}
                            <span className={cn('truncate text-xs', conv.unreadCount > 0 ? 'font-semibold text-soft' : 'text-muted', last?.deletedAt && 'italic')}>
                              {last ? `${last.type === 'TEXT' ? prefix : ''}${last.deletedAt ? 'Message deleted' : last.preview}` : 'No messages yet'}
                            </span>
                          </>
                        )}
                        <span className="ml-auto flex shrink-0 items-center gap-1">
                          {conv.isMuted && <BellOff size={13} className="text-muted" aria-label="Muted" />}
                          {conv.isPinned && <Pin size={12} className="text-muted" aria-label="Pinned" />}
                          {conv.unreadCount > 0 && (
                            <span
                              className={cn(
                                'flex h-5 min-w-[20px] items-center justify-center rounded-full px-1.5 text-[10.5px] font-bold',
                                conv.isMuted ? 'bg-surface3 text-soft' : 'bg-primary text-primary-contrast',
                              )}
                            >
                              {conv.unreadCount > 99 ? '99+' : conv.unreadCount}
                            </span>
                          )}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setMenu(menu?.conv.id === conv.id ? null : { anchor: e.currentTarget, conv });
                      }}
                      className={cn(
                        'absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-lg border border-line bg-surface text-muted shadow-soft transition hover:text-ink',
                        menu?.conv.id === conv.id ? 'opacity-100' : 'opacity-0 focus-visible:opacity-100 group-hover:opacity-100',
                      )}
                      aria-label={`Options for ${conv.name}`}
                      aria-haspopup="menu"
                    >
                      <span className="text-[15px] font-bold leading-none tracking-tighter">···</span>
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <Popover anchor={menu?.anchor || null} onClose={() => setMenu(null)} width={210} ariaLabel="Conversation options">
        {menu && (
          <>
            <button
              type="button"
              className="menu-item"
              onClick={() => {
                const conv = menu.conv;
                setMenu(null);
                void updateConversationSettings(conv.id, { isPinned: !conv.isPinned });
              }}
            >
              {menu.conv.isPinned ? <PinOff size={15} /> : <Pin size={15} />}
              {menu.conv.isPinned ? 'Unpin conversation' : 'Pin conversation'}
            </button>
            <button
              type="button"
              className="menu-item"
              onClick={() => {
                const conv = menu.conv;
                setMenu(null);
                void updateConversationSettings(conv.id, { isMuted: !conv.isMuted });
              }}
            >
              {menu.conv.isMuted ? <Bell size={15} /> : <BellOff size={15} />}
              {menu.conv.isMuted ? 'Unmute notifications' : 'Mute notifications'}
            </button>
            {menu.conv.unreadCount > 0 && (
              <button
                type="button"
                className="menu-item"
                onClick={() => {
                  const conv = menu.conv;
                  setMenu(null);
                  markReadLocal(conv.id);
                }}
              >
                <CheckCheck size={15} /> Mark as read
              </button>
            )}
          </>
        )}
      </Popover>
    </div>
  );
}
