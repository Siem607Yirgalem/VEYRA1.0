import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowDown, MessageCircleDashed, Sparkles } from 'lucide-react';
import type { Conversation, Message } from '@/types';
import { useAppStore } from '@/store/useAppStore';
import { cn, formatDateSeparator, isSameDay, shouldGroupWithPrevious } from '@/lib/utils';
import { Avatar, Spinner } from '@/components/ui';
import MessageBubble from './MessageBubble';

const EMPTY: Message[] = [];

export interface FocusRequest {
  id: string;
  nonce: number;
}

interface MessageListProps {
  conversation: Conversation;
  focusRequest: FocusRequest | null;
  onReply: (m: Message) => void;
  onForward: (m: Message) => void;
  onReport: (m: Message) => void;
  onJumpTo: (messageId: string) => void;
  onOpenImage: (url: string, alt: string) => void;
  onOpenProfile?: (username: string) => void;
}

function DateSeparator({ iso }: { iso: string }) {
  return (
    <div className="my-4 flex items-center gap-3 px-5" aria-hidden="true">
      <span className="h-px flex-1 bg-line/70" />
      <span className="rounded-full border border-line bg-surface px-3 py-1 text-[11px] font-bold text-muted shadow-sm">{formatDateSeparator(iso)}</span>
      <span className="h-px flex-1 bg-line/70" />
    </div>
  );
}

function ThreadSkeleton() {
  return (
    <div className="space-y-4 px-5 py-4">
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <div key={i} className={cn('flex', i % 2 ? 'justify-end' : 'justify-start')}>
          <div className={cn('skeleton h-11 rounded-2xl', i % 2 ? 'w-44 sm:w-56' : 'w-52 sm:w-72')} />
        </div>
      ))}
    </div>
  );
}

export default function MessageList({
  conversation,
  focusRequest,
  onReply,
  onForward,
  onReport,
  onJumpTo,
  onOpenImage,
  onOpenProfile,
}: MessageListProps) {
  const messages = useAppStore((s) => s.messages[conversation.id]) ?? EMPTY;
  const meta = useAppStore((s) => s.messageMeta[conversation.id]);
  const typing = useAppStore((s) => s.typing[conversation.id]);
  const user = useAppStore((s) => s.user);
  const loadOlderMessages = useAppStore((s) => s.loadOlderMessages);
  const jumpToMessage = useAppStore((s) => s.jumpToMessage);
  const sendMessage = useAppStore((s) => s.sendMessage);

  const scrollRef = useRef<HTMLDivElement>(null);
  const atBottomRef = useRef(true);
  const pendingPrepend = useRef<{ prevHeight: number; prevTop: number } | null>(null);
  const prevFirstId = useRef<string | undefined>(undefined);
  const prevLastId = useRef<string | undefined>(undefined);
  const pendingFocus = useRef<string | null>(null);
  const highlightTimer = useRef<number | null>(null);

  const [showJump, setShowJump] = useState(false);
  const [highlightId, setHighlightId] = useState<string | null>(null);

  const isGroup = conversation.type === 'GROUP';
  const typingUsers = (typing || []).filter((t) => t.userId !== user?.id);

  // ── Jump requests (from pinned banner, search results or reply previews) ──
  useEffect(() => {
    if (!focusRequest) return;
    pendingFocus.current = focusRequest.id;
    void jumpToMessage(conversation.id, focusRequest.id);
    const t = window.setTimeout(() => {
      if (pendingFocus.current === focusRequest.id && !scrollRef.current?.querySelector(`[data-mid="${focusRequest.id}"]`)) {
        pendingFocus.current = null;
      }
    }, 2000);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusRequest?.nonce]);

  // ── Keep scroll position stable across updates ─────────────────────────
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const first = messages[0];
    const last = messages[messages.length - 1];

    if (prevFirstId.current === undefined && prevLastId.current === undefined) {
      if (messages.length > 0) el.scrollTop = el.scrollHeight;
    } else if (pendingPrepend.current && first && first.id !== prevFirstId.current) {
      el.scrollTop = el.scrollHeight - pendingPrepend.current.prevHeight + pendingPrepend.current.prevTop;
      pendingPrepend.current = null;
    } else if (last && last.id !== prevLastId.current) {
      if (pendingFocus.current) {
        // A jump is in flight; the focus effect will position the viewport.
      } else if (last.senderId === user?.id || atBottomRef.current) {
        el.scrollTo({ top: el.scrollHeight, behavior: last.senderId === user?.id && !last.optimistic ? 'smooth' : 'auto' });
        setShowJump(false);
      } else {
        setShowJump(true);
      }
    }
    prevFirstId.current = first?.id;
    prevLastId.current = last?.id;
  }, [messages, user?.id]);

  // ── Scroll to a focused message once it has been rendered ──────────────
  useEffect(() => {
    const id = pendingFocus.current;
    if (!id) return;
    const node = scrollRef.current?.querySelector<HTMLElement>(`[data-mid="${id}"]`);
    if (!node) return;
    pendingFocus.current = null;
    node.scrollIntoView({ block: 'center', behavior: 'auto' });
    setHighlightId(id);
    if (highlightTimer.current) window.clearTimeout(highlightTimer.current);
    highlightTimer.current = window.setTimeout(() => setHighlightId(null), 2600);
  }, [messages, focusRequest?.nonce]);

  useEffect(
    () => () => {
      if (highlightTimer.current) window.clearTimeout(highlightTimer.current);
    },
    [],
  );

  const scrollToBottom = (behavior: ScrollBehavior = 'smooth') => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior });
    atBottomRef.current = true;
    setShowJump(false);
  };

  const loadOlder = async () => {
    const el = scrollRef.current;
    if (!el || !meta?.hasMoreBefore || meta.loading || pendingPrepend.current) return;
    pendingPrepend.current = { prevHeight: el.scrollHeight, prevTop: el.scrollTop };
    await loadOlderMessages(conversation.id);
    window.setTimeout(() => {
      pendingPrepend.current = null;
    }, 1500);
  };

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    atBottomRef.current = distance < 140;
    if (atBottomRef.current && showJump) setShowJump(false);
    if (el.scrollTop < 90 && meta?.hasMoreBefore && !meta.loading) void loadOlder();
  };

  const initialLoading = !meta?.loaded && messages.length === 0;

  const rows: ReactNode[] = [];
  messages.forEach((m, i) => {
    const prev = messages[i - 1];
    const next = messages[i + 1];
    const newDay = !prev || !isSameDay(prev.createdAt, m.createdAt);
    if (newDay) rows.push(<DateSeparator key={`date-${m.id}`} iso={m.createdAt} />);

    if (m.type === 'SYSTEM') {
      rows.push(
        <div key={m.id} data-mid={m.id} className="my-3 flex justify-center px-4">
          <span className={cn('bubble-system', highlightId === m.id && 'ring-4 ring-accent/60')}>{m.content}</span>
        </div>,
      );
      return;
    }

    const grouped = !newDay && shouldGroupWithPrevious(prev, m);
    const nextGrouped = Boolean(next && !next.type.includes('SYSTEM') && isSameDay(m.createdAt, next.createdAt) && shouldGroupWithPrevious(m, next));
    rows.push(
      <MessageBubble
        key={m.id}
        message={m}
        conversation={conversation}
        isOwn={m.senderId === user?.id}
        isGroup={isGroup}
        showAvatar={!nextGrouped}
        showName={!grouped}
        highlight={highlightId === m.id}
        currentUserId={user?.id || ''}
        onReply={onReply}
        onForward={onForward}
        onReport={onReport}
        onJumpTo={onJumpTo}
        onOpenImage={onOpenImage}
        onOpenProfile={onOpenProfile}
      />,
    );
  });

  return (
    <div className="relative min-h-0 flex-1">
      <div ref={scrollRef} onScroll={onScroll} className="scroll-thin h-full overflow-y-auto overflow-x-hidden pb-3 pt-1" role="log" aria-live="polite" aria-label="Messages">
        {messages.length > 0 && (
          <div className="flex justify-center px-4 py-2.5">
            {meta?.hasMoreBefore ? (
              meta.loading ? (
                <span className="flex items-center gap-2 text-xs font-medium text-muted">
                  <Spinner size={13} /> Loading earlier messages…
                </span>
              ) : (
                <button type="button" className="btn-ghost btn-sm" onClick={() => void loadOlder()}>
                  Load earlier messages
                </button>
              )
            ) : (
              <span className="rounded-full bg-surface/80 px-3 py-1 text-[11px] font-medium text-muted ring-1 ring-line/60">Beginning of this conversation</span>
            )}
          </div>
        )}

        {initialLoading ? (
          <ThreadSkeleton />
        ) : messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center px-6 pb-10 text-center">
            <div className="relative mb-4 flex h-16 w-16 items-center justify-center rounded-3xl bg-primary-soft text-primary">
              <MessageCircleDashed size={28} />
              <span className="absolute -right-1.5 -top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-accent text-white shadow-sm">
                <Sparkles size={13} />
              </span>
            </div>
            <h3 className="font-display text-lg font-bold text-ink">
              {isGroup ? `Welcome to ${conversation.name}` : `Say hello to ${conversation.otherUser?.name || conversation.name}`}
            </h3>
            <p className="mt-1.5 max-w-xs text-sm leading-relaxed text-muted">
              {isGroup ? 'This group is brand new. Kick things off with a message, a photo or a quick hello.' : 'No messages yet — this is the very beginning of your conversation.'}
            </p>
            <button
              type="button"
              className="btn-secondary btn-sm mt-5"
              onClick={() => void sendMessage(conversation.id, { content: '👋' })}
            >
              Send a wave 👋
            </button>
          </div>
        ) : (
          <>
            {rows}
            {typingUsers.length > 0 && (
              <div className="mt-3 flex items-end gap-2 px-3 sm:px-5">
                <div className="w-8 shrink-0" />
                <Avatar name={typingUsers[0].name} size={32} seed={typingUsers[0].userId} />
                <div className="bubble-other px-4 py-3" aria-label={`${typingUsers[0].name} is typing`}>
                  <span className="typing-dots flex items-center gap-1">
                    <span />
                    <span />
                    <span />
                  </span>
                </div>
              </div>
            )}
          </>
        )}
        <div className="h-1" />
      </div>

      {showJump && (
        <button
          type="button"
          onClick={() => scrollToBottom()}
          className="absolute bottom-4 right-4 z-10 flex items-center gap-1.5 rounded-full bg-primary px-3.5 py-2 text-xs font-bold text-primary-contrast shadow-lift transition hover:bg-primary-strong animate-fade-up sm:right-6"
        >
          <ArrowDown size={14} /> New messages
        </button>
      )}
    </div>
  );
}
