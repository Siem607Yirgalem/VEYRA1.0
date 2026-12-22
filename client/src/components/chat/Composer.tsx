import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { CornerUpLeft, File as FileIcon, Image as ImageIcon, Paperclip, RefreshCw, Send, Smile, X } from 'lucide-react';
import type { Conversation, Message, UploadFile } from '@/types';
import { useAppStore } from '@/store/useAppStore';
import { uploadFiles } from '@/lib/api';
import { getSocket } from '@/lib/socketClient';
import { cn, extensionOf, formatBytes, uid } from '@/lib/utils';
import { Spinner } from '@/components/ui';
import { Popover } from '@/components/Popover';
import EmojiPicker from './EmojiPicker';

export interface ComposerHandle {
  addFiles: (files: File[]) => void;
  focus: () => void;
}

interface PendingUpload {
  key: string;
  file: File;
  previewUrl?: string;
  progress: number;
  status: 'uploading' | 'done' | 'error';
  uploaded?: UploadFile;
  error?: string;
}

interface ComposerProps {
  conversation: Conversation;
  replyTo: Message | null;
  onCancelReply: () => void;
}

function replySnippet(message: Message): string {
  if (message.deletedAt) return 'Deleted message';
  if (message.content && message.content.trim()) return message.content.replace(/\s+/g, ' ').trim();
  const first = message.attachments?.[0];
  if (!first) return 'Message';
  if (first.kind === 'IMAGE') return 'Photo';
  if (first.kind === 'VIDEO') return 'Video';
  if (first.kind === 'AUDIO') return 'Audio';
  return first.fileName;
}

export const Composer = forwardRef<ComposerHandle, ComposerProps>(function Composer({ conversation, replyTo, onCancelReply }, ref) {
  const me = useAppStore((s) => s.user);
  const config = useAppStore((s) => s.config);
  const sendMessage = useAppStore((s) => s.sendMessage);
  const toast = useAppStore((s) => s.toast);

  const [text, setText] = useState('');
  const [pending, setPending] = useState<PendingUpload[]>([]);
  const [sending, setSending] = useState(false);
  const [emojiAnchor, setEmojiAnchor] = useState<HTMLElement | null>(null);

  const pendingRef = useRef<PendingUpload[]>([]);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const typingRef = useRef<{ active: boolean; lastSent: number; stopTimer: number | null }>({ active: false, lastSent: 0, stopTimer: null });

  const maxFiles = config?.maxUploadFiles ?? 10;
  const maxMb = config?.maxUploadMb ?? 25;
  const acceptAttr = (config?.allowedExtensions || []).map((e) => `.${e}`).join(',');
  const title = conversation.type === 'GROUP' ? conversation.name : conversation.otherUser?.name || conversation.name;

  const updatePending = useCallback((updater: (list: PendingUpload[]) => PendingUpload[]) => {
    pendingRef.current = updater(pendingRef.current);
    setPending(pendingRef.current);
  }, []);

  const stopTyping = useCallback(() => {
    const state = typingRef.current;
    if (state.stopTimer) {
      window.clearTimeout(state.stopTimer);
      state.stopTimer = null;
    }
    if (state.active) {
      state.active = false;
      getSocket()?.emit('typing:stop', { conversationId: conversation.id });
    }
  }, [conversation.id]);

  useEffect(() => {
    return () => {
      stopTyping();
      for (const p of pendingRef.current) {
        if (p.previewUrl) URL.revokeObjectURL(p.previewUrl);
      }
    };
  }, [stopTyping]);

  const startUpload = useCallback(
    (key: string, file: File) => {
      updatePending((list) => list.map((p) => (p.key === key ? { ...p, status: 'uploading', progress: 0, error: undefined } : p)));
      uploadFiles([file], (percent) => updatePending((list) => list.map((p) => (p.key === key ? { ...p, progress: percent } : p))))
        .then((res) => {
          updatePending((list) => list.map((p) => (p.key === key ? { ...p, status: 'done', uploaded: res.files[0], progress: 100 } : p)));
        })
        .catch((err) => {
          updatePending((list) =>
            list.map((p) => (p.key === key ? { ...p, status: 'error', error: err instanceof Error ? err.message : 'Upload failed' } : p)),
          );
        });
    },
    [updatePending],
  );

  const addFiles = useCallback(
    (files: File[]) => {
      if (!files.length) return;
      const allowed = new Set((config?.allowedExtensions || []).map((e) => e.toLowerCase()));
      const maxBytes = maxMb * 1024 * 1024;
      const slots = Math.max(0, maxFiles - pendingRef.current.length);
      const accepted: { key: string; file: File; previewUrl?: string }[] = [];
      let skippedCount = 0;
      let lastTypeError: string | null = null;

      for (const file of files) {
        const ext = extensionOf(file.name);
        if (allowed.size > 0 && !allowed.has(ext)) {
          lastTypeError = `.${ext || '?'} files aren’t supported. Try images, videos, documents or archives.`;
          continue;
        }
        if (file.size > maxBytes) {
          toast(`${file.name} is ${formatBytes(file.size)} — the limit is ${maxMb} MB per file.`, 'error');
          continue;
        }
        if (file.size === 0) {
          toast(`${file.name} is empty and can’t be shared.`, 'error');
          continue;
        }
        if (accepted.length >= slots) {
          skippedCount += 1;
          continue;
        }
        const key = uid();
        accepted.push({ key, file, previewUrl: file.type.startsWith('image/') ? URL.createObjectURL(file) : undefined });
      }

      if (lastTypeError) toast(lastTypeError, 'error');
      if (skippedCount > 0) toast(`You can attach up to ${maxFiles} files at once.`, 'info');
      if (accepted.length === 0) return;

      updatePending((list) => [
        ...list,
        ...accepted.map((a) => ({ key: a.key, file: a.file, previewUrl: a.previewUrl, progress: 0, status: 'uploading' as const })),
      ]);
      for (const a of accepted) startUpload(a.key, a.file);
      requestAnimationFrame(() => textareaRef.current?.focus());
    },
    [config, maxFiles, maxMb, startUpload, toast, updatePending],
  );

  const removePending = (key: string) => {
    const entry = pendingRef.current.find((p) => p.key === key);
    if (entry?.previewUrl) URL.revokeObjectURL(entry.previewUrl);
    updatePending((list) => list.filter((p) => p.key !== key));
  };

  useImperativeHandle(ref, () => ({
    addFiles,
    focus: () => textareaRef.current?.focus(),
  }));

  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(168, el.scrollHeight)}px`;
  }, [text]);

  const handleTextChange = (value: string) => {
    setText(value);
    const socket = getSocket();
    if (!socket?.connected) return;
    if (value.trim()) {
      const now = Date.now();
      const state = typingRef.current;
      if (!state.active || now - state.lastSent > 1600) {
        state.active = true;
        state.lastSent = now;
        socket.emit('typing:start', { conversationId: conversation.id });
      }
      if (state.stopTimer) window.clearTimeout(state.stopTimer);
      state.stopTimer = window.setTimeout(() => stopTyping(), 2600);
    } else {
      stopTyping();
    }
  };

  const insertEmoji = (emoji: string) => {
    const el = textareaRef.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? text.length;
    const next = text.slice(0, start) + emoji + text.slice(end);
    setText(next);
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      const pos = start + emoji.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const uploading = pending.some((p) => p.status === 'uploading');
  const ready = pending.filter((p) => p.status === 'done' && p.uploaded);
  const failed = pending.filter((p) => p.status === 'error');
  const canSend = (text.trim().length > 0 || ready.length > 0) && !uploading && failed.length === 0;

  const send = async () => {
    if (sending) return;
    const content = text.trim();
    if (!content && ready.length === 0) {
      if (uploading) toast('Your files are still uploading — one moment.', 'info');
      else if (failed.length) toast('Those uploads didn’t finish. Remove them or retry first.', 'error');
      return;
    }
    if (uploading) {
      toast('Hold on — your files are still uploading.', 'info');
      return;
    }
    if (failed.length) {
      toast('Remove or retry the failed uploads before sending.', 'info');
      return;
    }
    setSending(true);
    stopTyping();
    await sendMessage(conversation.id, {
      content: content || undefined,
      attachmentIds: ready.map((r) => r.uploaded!.id),
      optimisticAttachments: ready.map((r) => r.uploaded!),
      replyToId: replyTo?.id || null,
    });
    for (const p of pendingRef.current) {
      if (p.previewUrl) URL.revokeObjectURL(p.previewUrl);
    }
    updatePending(() => []);
    setText('');
    onCancelReply();
    setSending(false);
    requestAnimationFrame(() => textareaRef.current?.focus());
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send();
    } else if (e.key === 'Escape' && replyTo) {
      e.preventDefault();
      onCancelReply();
    }
  };

  return (
    <div className="relative shrink-0 border-t border-line bg-surface px-3 pb-2.5 pt-2.5 sm:px-5">
      {replyTo && (
        <div className="mb-2 flex items-center gap-2.5 rounded-2xl border border-line bg-surface2/80 px-3 py-2 animate-fade-up">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
            <CornerUpLeft size={15} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold text-primary">Replying to {replyTo.senderId === me?.id ? 'yourself' : replyTo.sender?.name || 'message'}</p>
            <p className="truncate text-xs text-muted">{replySnippet(replyTo)}</p>
          </div>
          <button type="button" className="icon-btn-sm" onClick={onCancelReply} aria-label="Cancel reply">
            <X size={15} />
          </button>
        </div>
      )}

      {pending.length > 0 && (
        <div className="no-scrollbar mb-2 flex gap-2 overflow-x-auto pb-0.5">
          {pending.map((p) => (
            <div key={p.key} className="relative flex w-[210px] shrink-0 items-center gap-2 rounded-2xl border border-line bg-surface2 p-2 pr-6">
              {p.previewUrl ? (
                <img src={p.previewUrl} alt="" className="h-10 w-10 shrink-0 rounded-lg object-cover" />
              ) : (
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-surface text-primary">
                  {p.file.type.startsWith('image/') ? <ImageIcon size={18} /> : <FileIcon size={18} />}
                </span>
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold text-ink">{p.file.name}</p>
                {p.status === 'uploading' ? (
                  <>
                    <div className="mt-1 h-1 overflow-hidden rounded-full bg-surface3">
                      <div className="h-full rounded-full bg-primary transition-all duration-200" style={{ width: `${Math.max(4, p.progress)}%` }} />
                    </div>
                    <p className="mt-0.5 text-[10px] font-medium text-muted">Uploading {p.progress}%</p>
                  </>
                ) : p.status === 'error' ? (
                  <button
                    type="button"
                    onClick={() => startUpload(p.key, p.file)}
                    className="mt-0.5 flex items-center gap-1 text-[10px] font-bold text-danger hover:underline"
                    title={p.error}
                  >
                    <RefreshCw size={10} /> Failed — tap to retry
                  </button>
                ) : (
                  <p className="mt-0.5 text-[10px] font-semibold text-success">Ready · {formatBytes(p.file.size)}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => removePending(p.key)}
                className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-surface text-muted shadow-sm transition hover:text-ink"
                aria-label={`Remove ${p.file.name}`}
              >
                <X size={12} />
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="flex items-end gap-1 rounded-[1.6rem] border border-line bg-surface2/70 p-1.5 pl-1.5 transition focus-within:border-primary/50 focus-within:ring-4 focus-within:ring-[var(--ring)]">
        <button
          type="button"
          className="icon-btn h-9 w-9 self-end"
          onClick={(e) => setEmojiAnchor(emojiAnchor ? null : e.currentTarget)}
          aria-label="Insert emoji"
          aria-haspopup="dialog"
        >
          <Smile size={20} />
        </button>
        <button
          type="button"
          className="icon-btn h-9 w-9 self-end"
          onClick={() => fileInputRef.current?.click()}
          aria-label="Attach files"
          title={`Attach files — up to ${maxFiles} files, ${maxMb} MB each`}
        >
          <Paperclip size={19} />
        </button>
        <textarea
          ref={textareaRef}
          rows={1}
          value={text}
          onChange={(e) => handleTextChange(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={replyTo ? 'Write a reply…' : `Message ${title}…`}
          className="scroll-thin max-h-[168px] min-h-[40px] flex-1 resize-none self-end bg-transparent px-1.5 py-2 text-[15px] leading-relaxed text-ink outline-none placeholder:text-muted"
          maxLength={4000}
          aria-label="Message text"
        />
        <button
          type="button"
          onClick={() => void send()}
          disabled={!canSend || sending}
          className={cn(
            'flex h-10 w-10 shrink-0 items-center justify-center self-end rounded-full transition active:scale-95 disabled:pointer-events-none',
            canSend && !sending
              ? 'bg-primary text-primary-contrast shadow-[0_8px_20px_-8px_var(--primary)] hover:bg-primary-strong'
              : 'bg-surface3 text-muted',
          )}
          aria-label="Send message"
        >
          {sending ? <Spinner size={17} /> : <Send size={18} />}
        </button>
      </div>

      <div className="mt-1.5 flex items-center justify-between px-2 text-[11px] text-muted">
        <span className="hidden sm:inline">{replyTo ? 'Press Esc to cancel the reply' : 'Enter to send · Shift + Enter for a new line'}</span>
        <span className="sm:hidden" />
        {text.length > 3600 && (
          <span className={cn('font-semibold', text.length >= 4000 && 'text-danger')}>{text.length}/4000</span>
        )}
      </div>

      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={acceptAttr}
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files || []);
          e.target.value = '';
          addFiles(files);
        }}
      />

      <Popover anchor={emojiAnchor} onClose={() => setEmojiAnchor(null)} width={320} align="start" offset={10} ariaLabel="Emoji picker">
        <EmojiPicker onPick={insertEmoji} />
      </Popover>
    </div>
  );
});
