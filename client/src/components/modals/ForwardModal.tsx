import { useEffect, useMemo, useState } from 'react';
import { Forward, Search, UsersRound } from 'lucide-react';
import type { Message } from '@/types';
import { useAppStore } from '@/store/useAppStore';
import { cn } from '@/lib/utils';
import { Avatar, Modal, Spinner } from '@/components/ui';

export default function ForwardModal({ message, onClose }: { message: Message | null; onClose: () => void }) {
  const conversations = useAppStore((s) => s.conversations);
  const forwardMessage = useAppStore((s) => s.forwardMessage);
  const toast = useAppStore((s) => s.toast);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (message) {
      setQuery('');
      setSelected([]);
    }
  }, [message]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter((c) => c.name.toLowerCase().includes(q) || c.otherUser?.username?.toLowerCase().includes(q));
  }, [conversations, query]);

  const toggle = (id: string) => {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const submit = async () => {
    if (!message || selected.length === 0) return;
    setBusy(true);
    try {
      await forwardMessage(message.id, selected);
      onClose();
    } catch {
      // store already surfaced the error
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={Boolean(message)}
      onClose={onClose}
      title="Forward message"
      subtitle="Choose one or more conversations to share this with."
      size="md"
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className="btn-primary" onClick={() => void submit()} disabled={busy || selected.length === 0}>
            {busy ? <Spinner size={15} /> : <Forward size={15} />}
            {busy ? 'Forwarding…' : selected.length > 0 ? `Forward to ${selected.length}` : 'Forward'}
          </button>
        </>
      }
    >
      {message && (
        <div className="mb-4 rounded-2xl border border-line bg-surface2 px-4 py-3">
          <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-muted">Message preview</p>
          <p className="mt-1.5 line-clamp-2 text-sm leading-relaxed text-soft">
            {message.deletedAt
              ? 'Deleted message'
              : message.content?.trim() ||
                (message.attachments.length > 0
                  ? `[${message.attachments[0].kind.toLowerCase()}] ${message.attachments[0].fileName}`
                  : 'Message')}
          </p>
        </div>
      )}

      <div className="relative mb-3">
        <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search conversations…"
          className="input pl-10"
          aria-label="Search conversations"
          autoFocus
        />
      </div>

      <div className="scroll-thin -mx-2 max-h-[46vh] overflow-y-auto px-2">
        {filtered.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted">No conversations match that search.</p>
        ) : (
          <ul className="space-y-0.5">
            {filtered.map((conv) => {
              const checked = selected.includes(conv.id);
              return (
                <li key={conv.id}>
                  <button
                    type="button"
                    onClick={() => toggle(conv.id)}
                    className={cn(
                      'flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition',
                      checked ? 'bg-primary-soft/70' : 'hover:bg-surface2',
                    )}
                  >
                    <span
                      className={cn(
                        'flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-md border transition',
                        checked ? 'border-primary bg-primary text-primary-contrast' : 'border-line-strong bg-surface',
                      )}
                    >
                      {checked && (
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M20 6 9 17l-5-5" />
                        </svg>
                      )}
                    </span>
                    <Avatar
                      name={conv.name}
                      src={conv.type === 'GROUP' ? conv.avatarUrl : conv.otherUser?.avatarUrl || conv.avatarUrl}
                      size={38}
                      seed={conv.type === 'GROUP' ? conv.name : conv.otherUser?.username || conv.name}
                      rounded={conv.type === 'GROUP' ? 'xl' : 'full'}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5 truncate text-sm font-semibold text-ink">
                        {conv.name}
                        {conv.type === 'GROUP' && <UsersRound size={13} className="shrink-0 text-muted" />}
                      </span>
                      <span className="block truncate text-xs text-muted">
                        {conv.type === 'GROUP' ? `${conv.memberCount} members` : conv.otherUser ? `@${conv.otherUser.username}` : 'Direct message'}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {selected.length > 0 && (
        <p className="mt-3 text-center text-xs text-muted">{selected.length} selected — the message will be copied to each conversation.</p>
      )}
    </Modal>
  );
}
