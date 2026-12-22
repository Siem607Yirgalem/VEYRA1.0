import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Ban,
  Check,
  CheckCheck,
  Clock,
  Copy,
  Flag,
  Forward,
  Pencil,
  Pin,
  PinOff,
  Reply,
  Trash2,
  X,
} from 'lucide-react';
import type { Conversation, Message } from '@/types';
import { useAppStore } from '@/store/useAppStore';
import { cn, formatFullDate, formatTime, QUICK_REACTIONS } from '@/lib/utils';
import { Avatar, ConfirmDialog } from '@/components/ui';
import { Popover } from '@/components/Popover';
import { AttachmentView } from './AttachmentView';

type Token = { type: 'text' | 'url' | 'mention'; value: string };

function tokenize(content: string): Token[] {
  const tokens: Token[] = [];
  const re = /(https?:\/\/[^\s<>"']+)|((?:^|(?<=\s))@[a-zA-Z0-9_]{3,30})/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(content)) !== null) {
    if (m.index > last) tokens.push({ type: 'text', value: content.slice(last, m.index) });
    if (m[1]) tokens.push({ type: 'url', value: m[1] });
    else if (m[2]) tokens.push({ type: 'mention', value: m[2] });
    last = m.index + m[0].length;
  }
  if (last < content.length) tokens.push({ type: 'text', value: content.slice(last) });
  return tokens;
}

function MessageText({
  content,
  isOwn,
  onOpenProfile,
}: {
  content: string;
  isOwn: boolean;
  onOpenProfile?: (username: string) => void;
}) {
  const tokens = useMemo(() => tokenize(content), [content]);
  return (
    <span className="whitespace-pre-wrap break-words">
      {tokens.map((t, i) => {
        if (t.type === 'url') {
          return (
            <a
              key={i}
              href={t.value}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className={cn('underline decoration-1 underline-offset-2', isOwn ? 'text-white' : 'text-primary')}
              onClick={(e) => e.stopPropagation()}
            >
              {t.value}
            </a>
          );
        }
        if (t.type === 'mention') {
          return (
            <button
              key={i}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenProfile?.(t.value.slice(1));
              }}
              className={cn(
                'rounded-md px-0.5 font-semibold transition',
                isOwn ? 'bg-white/20 text-white hover:bg-white/30' : 'bg-primary-soft text-primary hover:bg-primary/15',
              )}
            >
              {t.value}
            </button>
          );
        }
        return <span key={i}>{t.value}</span>;
      })}
    </span>
  );
}

function replyPreviewText(reply: NonNullable<Message['replyTo']>): string {
  if (reply.deleted) return 'Deleted message';
  if (reply.content && reply.content.trim()) return reply.content.replace(/\s+/g, ' ').trim();
  if (reply.attachmentKind === 'IMAGE') return 'Photo';
  if (reply.attachmentKind === 'VIDEO') return 'Video';
  if (reply.attachmentKind === 'AUDIO') return 'Audio';
  if (reply.fileName) return reply.fileName;
  return 'Message';
}

export interface MessageBubbleProps {
  message: Message;
  conversation: Conversation;
  isOwn: boolean;
  isGroup: boolean;
  showAvatar: boolean;
  showName: boolean;
  highlight: boolean;
  currentUserId: string;
  onReply: (m: Message) => void;
  onForward: (m: Message) => void;
  onReport: (m: Message) => void;
  onJumpTo: (messageId: string) => void;
  onOpenImage: (url: string, alt: string) => void;
  onOpenProfile?: (username: string) => void;
}

export default function MessageBubble({
  message,
  conversation,
  isOwn,
  isGroup,
  showAvatar,
  showName,
  highlight,
  currentUserId,
  onReply,
  onForward,
  onReport,
  onJumpTo,
  onOpenImage,
  onOpenProfile,
}: MessageBubbleProps) {
  const toast = useAppStore((s) => s.toast);
  const editMessage = useAppStore((s) => s.editMessage);
  const deleteMessage = useAppStore((s) => s.deleteMessage);
  const toggleReaction = useAppStore((s) => s.toggleReaction);
  const togglePin = useAppStore((s) => s.togglePin);
  const retryMessage = useAppStore((s) => s.retryMessage);

  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(message.content || '');
  const [saving, setSaving] = useState(false);
  const editRef = useRef<HTMLTextAreaElement>(null);

  const deleted = Boolean(message.deletedAt);
  const pinned = Boolean(message.pinnedAt);
  const attachments = deleted ? [] : message.attachments || [];
  const images = attachments.filter((a) => a.kind === 'IMAGE');
  const otherFiles = attachments.filter((a) => a.kind !== 'IMAGE');
  const hasAttachments = attachments.length > 0;
  const content = deleted ? null : message.content;
  const canEdit = isOwn && !deleted && !message.optimistic && !message.failed && Boolean(message.content) && message.type === 'TEXT';

  useEffect(() => {
    if (!editing) return;
    const el = editRef.current;
    if (!el) return;
    el.focus();
    const len = el.value.length;
    el.setSelectionRange(len, len);
    el.style.height = 'auto';
    el.style.height = `${Math.min(180, el.scrollHeight)}px`;
  }, [editing]);

  const closeMenu = () => setMenuAnchor(null);

  const startEdit = () => {
    setDraft(message.content || '');
    setEditing(true);
    closeMenu();
  };

  const cancelEdit = () => {
    setEditing(false);
    setDraft(message.content || '');
  };

  const saveEdit = async () => {
    const next = draft.trim();
    if (!next) {
      toast('A message can’t be empty. Delete it instead if you no longer want it.', 'info');
      return;
    }
    if (next === (message.content || '').trim()) {
      cancelEdit();
      return;
    }
    setSaving(true);
    try {
      await editMessage(message.id, next);
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  const copyText = async () => {
    closeMenu();
    if (!message.content) return;
    try {
      await navigator.clipboard.writeText(message.content);
      toast('Message copied', 'success');
    } catch {
      toast('Your browser blocked clipboard access.', 'error');
    }
  };

  const statusIcon = () => {
    if (message.failed) return <AlertCircle size={13} />;
    if (message.optimistic) return <Clock size={12} />;
    if (message.status === 'read') return <CheckCheck size={14} className="text-[#a5f3fc]" aria-label="Read" />;
    if (message.status === 'delivered') return <CheckCheck size={14} aria-label="Delivered" />;
    return <Check size={14} aria-label="Sent" />;
  };

  const senderName = message.sender?.name || 'Member';
  const senderUsername = message.sender?.username || '';

  return (
    <div
      data-mid={message.id}
      className={cn(
        'group flex w-full items-end gap-2 px-3 sm:px-5',
        isOwn ? 'flex-row-reverse' : 'flex-row',
        showAvatar ? 'mt-3' : 'mt-[3px]',
      )}
    >
      {!isOwn && (
        <div className="w-8 shrink-0 self-end">
          {showAvatar && (
            <button
              type="button"
              onClick={() => senderUsername && onOpenProfile?.(senderUsername)}
              className="rounded-full transition hover:opacity-85 active:scale-95"
              aria-label={`View ${senderName}’s profile`}
            >
              <Avatar name={senderName} src={message.sender?.avatarUrl} size={32} seed={senderUsername} />
            </button>
          )}
        </div>
      )}

      <div className={cn('relative flex min-w-0 max-w-[82%] flex-col sm:max-w-[74%] lg:max-w-[66%]', isOwn ? 'items-end' : 'items-start')}>
        {showName && !isOwn && isGroup && (
          <button
            type="button"
            onClick={() => senderUsername && onOpenProfile?.(senderUsername)}
            className="mb-1 px-1.5 text-xs font-bold text-primary transition hover:underline"
          >
            {senderName}
          </button>
        )}

        <div className={cn('relative flex max-w-full', isOwn ? 'justify-end' : 'justify-start')}>
          <div
            className={cn(
              'relative min-w-0 text-[14.5px] leading-relaxed transition-shadow duration-500',
              isOwn ? 'bubble-own' : 'bubble-other',
              hasAttachments ? 'p-1.5' : 'px-3.5 py-2',
              deleted && 'px-3.5 py-2',
              highlight && 'ring-4 ring-accent/60 ring-offset-2 ring-offset-chat',
            )}
          >
            {deleted ? (
              <span className={cn('flex items-center gap-1.5 text-[13px] italic', isOwn ? 'text-white/75' : 'text-muted')}>
                <Ban size={14} /> This message was deleted
              </span>
            ) : editing ? (
              <div className="w-[min(70vw,340px)]">
                <textarea
                  ref={editRef}
                  value={draft}
                  onChange={(e) => {
                    setDraft(e.target.value);
                    e.target.style.height = 'auto';
                    e.target.style.height = `${Math.min(180, e.target.scrollHeight)}px`;
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void saveEdit();
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      cancelEdit();
                    }
                  }}
                  maxLength={4000}
                  rows={2}
                  className={cn(
                    'w-full resize-none rounded-xl px-2.5 py-1.5 text-sm leading-relaxed outline-none',
                    isOwn ? 'bg-black/25 text-white placeholder:text-white/60' : 'border border-line bg-surface text-ink',
                  )}
                  aria-label="Edit message"
                />
                <div className="mt-1.5 flex items-center justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={cancelEdit}
                    disabled={saving}
                    className={cn('rounded-lg px-2.5 py-1 text-xs font-bold transition', isOwn ? 'bg-white/15 text-white hover:bg-white/25' : 'bg-surface2 text-soft hover:bg-surface3')}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => void saveEdit()}
                    disabled={saving}
                    className={cn('rounded-lg px-2.5 py-1 text-xs font-bold transition disabled:opacity-60', isOwn ? 'bg-white text-primary hover:bg-white/90' : 'bg-primary text-primary-contrast hover:bg-primary-strong')}
                  >
                    {saving ? 'Saving…' : 'Save'}
                  </button>
                </div>
              </div>
            ) : (
              <>
                {message.forwarded && (
                  <div className={cn('mb-1 flex items-center gap-1 text-[11px] font-semibold', isOwn ? 'text-white/70' : 'text-muted', hasAttachments && 'px-2 pt-1')}>
                    <Forward size={11} /> Forwarded
                  </div>
                )}

                {message.replyTo && (
                  <button
                    type="button"
                    onClick={() => message.replyTo && onJumpTo(message.replyTo.id)}
                    className={cn(
                      'flex w-full items-stretch gap-2 rounded-xl px-2.5 py-1.5 text-left transition',
                      hasAttachments && 'mb-1.5 mt-0.5',
                      isOwn ? 'bg-black/20 hover:bg-black/30' : 'bg-surface2 hover:bg-surface3',
                    )}
                    title="Go to replied message"
                  >
                    <span className={cn('w-1 shrink-0 rounded-full', isOwn ? 'bg-white/70' : 'bg-primary')} />
                    <span className="min-w-0 flex-1">
                      <span className={cn('block truncate text-[11px] font-bold', isOwn ? 'text-white' : 'text-primary')}>
                        {message.replyTo.senderId === currentUserId ? 'You' : message.replyTo.senderName}
                      </span>
                      <span className={cn('block truncate text-xs', isOwn ? 'text-white/80' : 'text-muted')}>{replyPreviewText(message.replyTo)}</span>
                    </span>
                  </button>
                )}

                {images.length > 0 && (
                  images.length === 1 ? (
                    <div className={cn('flex', hasAttachments && 'p-0.5')}>
                      <AttachmentView attachment={images[0]} isOwn={isOwn} onOpenImage={onOpenImage} />
                    </div>
                  ) : (
                    <div className={cn('grid w-[min(68vw,300px)] grid-cols-2 gap-1.5', hasAttachments && 'p-0.5')}>
                      {images.map((img) => (
                        <button
                          key={img.fileId}
                          type="button"
                          onClick={() => onOpenImage(img.url, img.fileName)}
                          className={cn(
                            'group/img relative aspect-square overflow-hidden rounded-xl bg-surface3',
                            isOwn ? 'ring-1 ring-white/15' : 'ring-1 ring-line',
                          )}
                          title={img.fileName}
                        >
                          <img
                            src={img.thumbnailUrl || img.url}
                            alt={img.fileName}
                            loading="lazy"
                            draggable={false}
                            className="h-full w-full object-cover transition duration-300 group-hover/img:scale-105"
                          />
                        </button>
                      ))}
                    </div>
                  )
                )}

                {otherFiles.length > 0 && (
                  <div className={cn('flex flex-col gap-1.5', (images.length > 0 || hasAttachments) && 'p-0.5')}>
                    {otherFiles.map((att) => (
                      <AttachmentView key={att.fileId} attachment={att} isOwn={isOwn} onOpenImage={onOpenImage} />
                    ))}
                  </div>
                )}

                {content && content.trim() && (
                  <div className={cn(hasAttachments && 'px-2 pb-0.5 pt-1.5')}>
                    <MessageText content={content} isOwn={isOwn} onOpenProfile={onOpenProfile} />
                  </div>
                )}
              </>
            )}

            <div
              className={cn(
                'mt-1 flex items-center justify-end gap-1.5 text-[10.5px] font-medium leading-none',
                isOwn ? 'text-white/70' : 'text-muted',
                hasAttachments && !editing && 'px-2 pb-1',
              )}
            >
              {pinned && <Pin size={11} className={isOwn ? 'text-white/85' : 'text-primary'} aria-label="Pinned" />}
              {message.editedAt && !deleted && <span>edited</span>}
              <span title={formatFullDate(message.createdAt)}>{formatTime(message.createdAt)}</span>
              {isOwn && message.type === 'TEXT' && statusIcon()}
            </div>
          </div>

          {!editing && !message.optimistic && (
            <button
              type="button"
              onClick={(e) => setMenuAnchor(menuAnchor ? null : e.currentTarget)}
              className={cn(
                'absolute bottom-0.5 flex h-7 w-7 items-center justify-center rounded-full border border-line bg-surface text-muted shadow-soft transition hover:text-ink focus-visible:opacity-100 sm:opacity-0 sm:group-hover:opacity-100',
                menuAnchor && 'opacity-100',
                isOwn ? '-left-9' : '-right-9',
              )}
              aria-label="Message actions"
              aria-haspopup="menu"
            >
              <span className="text-[15px] font-bold leading-none tracking-tighter">···</span>
            </button>
          )}
        </div>

        {message.failed && (
          <button
            type="button"
            onClick={() => void retryMessage(conversation.id, message.id)}
            className="mt-1.5 inline-flex items-center gap-1.5 rounded-full bg-danger-soft px-2.5 py-1 text-[11px] font-bold text-danger transition hover:brightness-95"
          >
            <AlertCircle size={12} /> Not delivered · Tap to retry
          </button>
        )}

        {message.reactions.length > 0 && !deleted && (
          <div className={cn('mt-1 flex flex-wrap gap-1', isOwn ? 'justify-end' : 'justify-start')}>
            {message.reactions.map((r) => {
              const mine = r.userIds.includes(currentUserId);
              return (
                <button
                  key={r.emoji}
                  type="button"
                  onClick={() => void toggleReaction(message.id, r.emoji)}
                  className={cn(
                    'flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs shadow-sm transition active:scale-95',
                    mine ? 'border-primary/40 bg-primary-soft text-primary' : 'border-line bg-surface text-soft hover:bg-surface2',
                  )}
                  title={`${r.count} ${r.count === 1 ? 'reaction' : 'reactions'} — click to ${mine ? 'remove yours' : 'react'}`}
                >
                  <span className="text-[13px] leading-none">{r.emoji}</span>
                  <span className="font-bold leading-none">{r.count}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <Popover anchor={menuAnchor} onClose={closeMenu} width={236} align={isOwn ? 'start' : 'end'} ariaLabel="Message actions">
        {!deleted && (
          <div className="mb-1 flex items-center justify-between gap-0.5 border-b border-line px-1 pb-1.5">
            {QUICK_REACTIONS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => {
                  closeMenu();
                  void toggleReaction(message.id, emoji);
                }}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[18px] leading-none transition hover:scale-110 hover:bg-surface2 active:scale-95"
                aria-label={`React with ${emoji}`}
              >
                {emoji}
              </button>
            ))}
          </div>
        )}
        {!deleted && (
          <button type="button" className="menu-item" onClick={() => { closeMenu(); onReply(message); }}>
            <Reply size={15} /> Reply
          </button>
        )}
        {!deleted && content && (
          <button type="button" className="menu-item" onClick={() => void copyText()}>
            <Copy size={15} /> Copy text
          </button>
        )}
        {!deleted && (
          <button type="button" className="menu-item" onClick={() => { closeMenu(); onForward(message); }}>
            <Forward size={15} /> Forward
          </button>
        )}
        {!deleted && (
          <button
            type="button"
            className="menu-item"
            onClick={() => {
              closeMenu();
              void togglePin(message.id);
            }}
          >
            {pinned ? <PinOff size={15} /> : <Pin size={15} />} {pinned ? 'Unpin message' : 'Pin message'}
          </button>
        )}
        {canEdit && (
          <button type="button" className="menu-item" onClick={startEdit}>
            <Pencil size={15} /> Edit message
          </button>
        )}
        {isOwn && !deleted && (
          <button
            type="button"
            className="menu-item text-danger hover:bg-danger-soft hover:text-danger"
            onClick={() => {
              closeMenu();
              setConfirmDelete(true);
            }}
          >
            <Trash2 size={15} /> Delete message
          </button>
        )}
        {!isOwn && !deleted && (
          <button
            type="button"
            className="menu-item text-danger hover:bg-danger-soft hover:text-danger"
            onClick={() => {
              closeMenu();
              onReport(message);
            }}
          >
            <Flag size={15} /> Report message
          </button>
        )}
      </Popover>

      <ConfirmDialog
        open={confirmDelete}
        title="Delete this message?"
        message="It will be removed for everyone in the conversation. This can’t be undone."
        confirmLabel="Delete"
        danger
        onClose={() => setConfirmDelete(false)}
        onConfirm={async () => {
          setConfirmDelete(false);
          await deleteMessage(message.id);
        }}
      />
    </div>
  );
}
