import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import {
  ArrowLeft,
  Info,
  MessageSquareText,
  Phone,
  Pin,
  PinOff,
  Search,
  UploadCloud,
  Video,
  X,
} from 'lucide-react';
import type { Conversation, Message } from '@/types';
import { useAppStore } from '@/store/useAppStore';
import { api } from '@/lib/api';
import { callManager } from '@/lib/callManager';
import { cn, formatDateSeparator, formatLastSeen, formatListTime, useDebounced } from '@/lib/utils';
import { Avatar, ImageLightbox, Spinner } from '@/components/ui';
import ReportModal, { type ReportTarget } from '@/components/ReportModal';
import ForwardModal from '@/components/modals/ForwardModal';
import MessageList, { type FocusRequest } from './MessageList';
import { Composer, type ComposerHandle } from './Composer';

const EMPTY_MESSAGES: Message[] = [];

interface SearchResult {
  id: string;
  content: string;
  senderId: string;
  senderName: string;
  createdAt: string;
}

function previewOf(message: Message): string {
  if (message.deletedAt) return 'Deleted message';
  if (message.content && message.content.trim()) return message.content.replace(/\s+/g, ' ').trim();
  const first = message.attachments?.[0];
  if (!first) return 'Message';
  if (first.kind === 'IMAGE') return 'Photo';
  if (first.kind === 'VIDEO') return 'Video';
  if (first.kind === 'AUDIO') return 'Audio';
  return first.fileName;
}

function HighlightMatch({ text, query }: { text: string; query: string }) {
  const q = query.trim();
  if (!q) return <>{text}</>;
  const lower = text.toLowerCase();
  const lowerQ = q.toLowerCase();
  const parts: JSX.Element[] = [];
  let from = 0;
  let idx = lower.indexOf(lowerQ);
  let key = 0;
  while (idx !== -1) {
    if (idx > from) parts.push(<span key={key++}>{text.slice(from, idx)}</span>);
    parts.push(
      <mark key={key++} className="rounded bg-warning-soft px-0.5 font-semibold text-ink">
        {text.slice(idx, idx + q.length)}
      </mark>,
    );
    from = idx + q.length;
    idx = lower.indexOf(lowerQ, from);
  }
  if (from < text.length) parts.push(<span key={key++}>{text.slice(from)}</span>);
  return <>{parts}</>;
}

export default function ChatWindow({
  conversation,
  onBack,
  infoOpen,
  onToggleInfo,
  onOpenProfile,
}: {
  conversation: Conversation;
  onBack: () => void;
  infoOpen: boolean;
  onToggleInfo: () => void;
  onOpenProfile: (username: string) => void;
}) {
  const me = useAppStore((s) => s.user);
  const toast = useAppStore((s) => s.toast);
  const messages = useAppStore((s) => s.messages[conversation.id]) ?? EMPTY_MESSAGES;
  const typing = useAppStore((s) => s.typing[conversation.id]);

  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [focusRequest, setFocusRequest] = useState<FocusRequest | null>(null);
  const focusCounter = useRef(0);
  const [lightbox, setLightbox] = useState<{ url: string; alt: string } | null>(null);
  const [forwardMessage, setForwardMessage] = useState<Message | null>(null);
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  const [pinned, setPinned] = useState<Message[]>([]);

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedQuery = useDebounced(searchQuery, 280);
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const [dragActive, setDragActive] = useState(false);
  const dragDepth = useRef(0);
  const composerRef = useRef<ComposerHandle>(null);

  const isGroup = conversation.type === 'GROUP';
  const other = conversation.otherUser;
  const blockedByMe = Boolean(other?.blockedByMe);
  const blockedMe = Boolean(other?.blockedMe);
  const canMessage = !blockedByMe && !blockedMe;

  const typingUsers = (typing || []).filter((t) => t.userId !== me?.id);
  const typingNames = typingUsers.map((t) => t.name);

  const subtitle = typingNames.length > 0 ? (
    <span className="text-primary">
      {isGroup ? `${typingNames.slice(0, 2).join(', ')}${typingNames.length > 2 ? ' and others' : ''} typing…` : 'typing…'}
    </span>
  ) : isGroup ? (
    `${conversation.memberCount} ${conversation.memberCount === 1 ? 'member' : 'members'}`
  ) : other ? (
    formatLastSeen(other.lastSeenAt, other.online)
  ) : (
    ''
  );

  // Reset per-conversation UI state
  useEffect(() => {
    setReplyTo(null);
    setSearchOpen(false);
    setSearchQuery('');
    setSearchResults([]);
    setForwardMessage(null);
    setReportTarget(null);
    setFocusRequest(null);
  }, [conversation.id]);

  // Pinned messages
  const pinKey = useMemo(
    () =>
      messages
        .filter((m) => m.pinnedAt)
        .map((m) => `${m.id}:${m.pinnedAt}`)
        .join('|'),
    [messages],
  );
  useEffect(() => {
    let alive = true;
    api<{ messages: Message[] }>(`/api/conversations/${conversation.id}/pinned`)
      .then((res) => {
        if (alive) setPinned(res.messages);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [conversation.id, pinKey]);

  // In-conversation search
  useEffect(() => {
    if (!searchOpen) return;
    const q = debouncedQuery.trim();
    if (!q) {
      setSearchResults([]);
      setSearching(false);
      return;
    }
    let alive = true;
    setSearching(true);
    api<{ results: SearchResult[] }>(`/api/conversations/${conversation.id}/messages/search?q=${encodeURIComponent(q)}`)
      .then((res) => {
        if (alive) setSearchResults(res.results);
      })
      .catch(() => {
        if (alive) setSearchResults([]);
      })
      .finally(() => {
        if (alive) setSearching(false);
      });
    return () => {
      alive = false;
    };
  }, [debouncedQuery, searchOpen, conversation.id]);

  useEffect(() => {
    if (searchOpen) requestAnimationFrame(() => searchInputRef.current?.focus());
  }, [searchOpen]);

  const requestFocus = (id: string) => {
    focusCounter.current += 1;
    setFocusRequest({ id, nonce: focusCounter.current });
  };

  const jumpFromSearch = (id: string) => {
    setSearchOpen(false);
    setSearchQuery('');
    setSearchResults([]);
    requestFocus(id);
  };

  const startCall = (type: 'VOICE' | 'VIDEO') => {
    const cfg = useAppStore.getState().config;
    if (isGroup && cfg && !cfg.groupCallsEnabled) {
      toast('Group calls are turned off right now.', 'info');
      return;
    }
    if (blockedByMe) {
      toast('Unblock this person before starting a call.', 'info');
      return;
    }
    if (blockedMe) {
      toast('You can’t call this person right now.', 'info');
      return;
    }
    if (isGroup && conversation.memberCount < 2) {
      toast('Invite someone to the group before starting a call.', 'info');
      return;
    }
    void callManager.startCall(conversation, type);
  };

  // ── Drag & drop ────────────────────────────────────────────────
  const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types || []).includes('Files');
  const onDragEnter = (e: DragEvent) => {
    if (!hasFiles(e) || !canMessage) return;
    e.preventDefault();
    dragDepth.current += 1;
    setDragActive(true);
  };
  const onDragOver = (e: DragEvent) => {
    if (!hasFiles(e) || !canMessage) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };
  const onDragLeave = (e: DragEvent) => {
    if (!hasFiles(e)) return;
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragActive(false);
  };
  const onDrop = (e: DragEvent) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth.current = 0;
    setDragActive(false);
    const files = Array.from(e.dataTransfer.files || []);
    if (files.length && canMessage) composerRef.current?.addFiles(files);
  };

  const topPinned = pinned[0] || null;

  return (
    <section
      className="relative flex h-full min-w-0 flex-1 flex-col bg-chat"
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      aria-label={`Conversation with ${conversation.name}`}
    >
      {/* ── Header ─────────────────────────────────────────────── */}
      <header className="flex h-[68px] shrink-0 items-center gap-2 border-b border-line bg-surface/90 px-3 backdrop-blur sm:px-4">
        <button type="button" className="icon-btn md:hidden" onClick={onBack} aria-label="Back to conversations">
          <ArrowLeft size={20} />
        </button>
        <button
          type="button"
          onClick={onToggleInfo}
          className="flex min-w-0 flex-1 items-center gap-3 rounded-2xl px-1 py-1 text-left transition hover:bg-surface2/70"
          title="View conversation details"
        >
          <Avatar
            name={conversation.name}
            src={isGroup ? conversation.avatarUrl : other?.avatarUrl || conversation.avatarUrl}
            size={44}
            seed={isGroup ? conversation.name : other?.username || conversation.name}
            showStatus={!isGroup && Boolean(other)}
            online={other?.online}
            rounded={isGroup ? 'xl' : 'full'}
          />
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5">
              <span className="truncate font-display text-[16px] font-bold tracking-[-0.02em] text-ink">{conversation.name}</span>
              {conversation.isMuted && <span className="badge badge-neutral shrink-0">Muted</span>}
            </span>
            <span className="mt-0.5 block truncate text-xs font-medium text-muted">{subtitle}</span>
          </span>
        </button>

        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            className={cn('icon-btn', searchOpen && 'bg-primary-soft text-primary hover:bg-primary-soft hover:text-primary')}
            onClick={() => {
              setSearchOpen((v) => !v);
              if (searchOpen) {
                setSearchQuery('');
                setSearchResults([]);
              }
            }}
            aria-label="Search in conversation"
            title="Search in conversation"
            aria-pressed={searchOpen}
          >
            <Search size={19} />
          </button>
          <button
            type="button"
            className="icon-btn hidden sm:inline-flex"
            onClick={() => startCall('VOICE')}
            aria-label="Start voice call"
            title={isGroup ? 'Start group voice call' : 'Voice call'}
          >
            <Phone size={19} />
          </button>
          <button
            type="button"
            className="icon-btn hidden sm:inline-flex"
            onClick={() => startCall('VIDEO')}
            aria-label="Start video call"
            title={isGroup ? 'Start group video call' : 'Video call'}
          >
            <Video size={20} />
          </button>
          <button
            type="button"
            className={cn('icon-btn', infoOpen && 'bg-primary-soft text-primary hover:bg-primary-soft hover:text-primary')}
            onClick={onToggleInfo}
            aria-label="Conversation details"
            title="Conversation details"
            aria-pressed={infoOpen}
          >
            <Info size={20} />
          </button>
        </div>
      </header>

      {/* ── Search bar & results ───────────────────────────────── */}
      {searchOpen && (
        <div className="shrink-0 border-b border-line bg-surface animate-fade-in">
          <div className="flex items-center gap-2 px-3 py-2.5 sm:px-4">
            <div className="relative flex-1">
              <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
              <input
                ref={searchInputRef}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setSearchOpen(false);
                    setSearchQuery('');
                    setSearchResults([]);
                  }
                }}
                placeholder="Search messages in this conversation…"
                className="input py-2 pl-10 pr-9"
                aria-label="Search messages"
              />
              {searching && <Spinner size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-primary" />}
            </div>
            <button
              type="button"
              className="icon-btn"
              onClick={() => {
                setSearchOpen(false);
                setSearchQuery('');
                setSearchResults([]);
              }}
              aria-label="Close search"
            >
              <X size={18} />
            </button>
          </div>
          {debouncedQuery.trim() && !searching && (
            <div className="scroll-thin max-h-[38vh] overflow-y-auto border-t border-line">
              {searchResults.length === 0 ? (
                <p className="px-4 py-6 text-center text-sm text-muted">No messages match “{debouncedQuery.trim()}”.</p>
              ) : (
                <ul className="divide-y divide-line/70">
                  {searchResults.map((r) => (
                    <li key={r.id}>
                      <button
                        type="button"
                        onClick={() => jumpFromSearch(r.id)}
                        className="flex w-full items-start gap-3 px-4 py-2.5 text-left transition hover:bg-surface2"
                      >
                        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary">
                          <MessageSquareText size={15} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center justify-between gap-2">
                            <span className="truncate text-xs font-bold text-ink">{r.senderId === me?.id ? 'You' : r.senderName}</span>
                            <span className="shrink-0 text-[11px] text-muted">{formatListTime(r.createdAt)}</span>
                          </span>
                          <span className="mt-0.5 line-clamp-2 block text-sm leading-snug text-soft">
                            <HighlightMatch text={r.content} query={debouncedQuery} />
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}

      {/* ── Pinned banner ──────────────────────────────────────── */}
      {topPinned && !searchOpen && (
        <div className="flex shrink-0 items-center gap-1 border-b border-line bg-surface/80 px-3 py-1.5 backdrop-blur sm:px-4">
          <button type="button" onClick={() => requestFocus(topPinned.id)} className="flex min-w-0 flex-1 items-center gap-2.5 rounded-xl px-2 py-1 text-left transition hover:bg-surface2">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary">
              <Pin size={15} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[11px] font-bold uppercase tracking-[0.1em] text-primary">
                Pinned message{pinned.length > 1 ? ` · ${pinned.length}` : ''}
              </span>
              <span className="block truncate text-xs text-soft">{previewOf(topPinned)}</span>
            </span>
          </button>
          <button
            type="button"
            className="icon-btn-sm"
            onClick={() => void useAppStore.getState().togglePin(topPinned.id)}
            aria-label="Unpin message"
            title="Unpin"
          >
            <PinOff size={15} />
          </button>
        </div>
      )}

      {/* ── Messages ───────────────────────────────────────────── */}
      <div className="chat-wallpaper relative flex min-h-0 flex-1 flex-col">
        <MessageList
          key={conversation.id}
          conversation={conversation}
          focusRequest={focusRequest}
          onReply={(m) => {
            setReplyTo(m);
            composerRef.current?.focus();
          }}
          onForward={(m) => setForwardMessage(m)}
          onReport={(m) =>
            setReportTarget({
              type: 'MESSAGE',
              messageId: m.id,
              userId: m.senderId,
              name: m.sender?.name || 'Member',
              preview: previewOf(m),
            })
          }
          onJumpTo={requestFocus}
          onOpenImage={(url, alt) => setLightbox({ url, alt })}
          onOpenProfile={onOpenProfile}
        />

        {dragActive && (
          <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-primary/10 p-6 backdrop-blur-[2px] animate-fade-in">
            <div className="flex flex-col items-center rounded-3xl border-2 border-dashed border-primary bg-surface/95 px-10 py-8 text-center shadow-lift">
              <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary-soft text-primary">
                <UploadCloud size={26} />
              </span>
              <p className="mt-3 font-display text-lg font-bold text-ink">Drop files to share</p>
              <p className="mt-1 text-sm text-muted">Photos, videos, documents and archives — up to {useAppStore.getState().config?.maxUploadFiles ?? 10} at a time.</p>
            </div>
          </div>
        )}
      </div>

      {/* ── Composer ───────────────────────────────────────────── */}
      {canMessage ? (
        <Composer key={conversation.id} ref={composerRef} conversation={conversation} replyTo={replyTo} onCancelReply={() => setReplyTo(null)} />
      ) : (
        <div className="shrink-0 border-t border-line bg-surface px-4 py-4">
          <div className="flex flex-col items-center justify-between gap-3 rounded-2xl border border-line bg-surface2/80 px-4 py-3 text-center sm:flex-row sm:text-left">
            <p className="text-sm font-medium text-soft">
              {blockedByMe ? 'You blocked this person. Unblock them from their profile to send messages.' : 'You can’t send messages to this person right now.'}
            </p>
            {blockedByMe && other && (
              <button type="button" className="btn-secondary btn-sm shrink-0" onClick={() => onOpenProfile(other.username)}>
                View profile
              </button>
            )}
          </div>
        </div>
      )}

      <ImageLightbox src={lightbox?.url || null} alt={lightbox?.alt || ''} onClose={() => setLightbox(null)} />
      {forwardMessage && <ForwardModal message={forwardMessage} onClose={() => setForwardMessage(null)} />}
      <ReportModal target={reportTarget} onClose={() => setReportTarget(null)} />
    </section>
  );
}
