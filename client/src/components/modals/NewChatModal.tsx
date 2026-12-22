import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, Clock, MessageCircle, Search, UserCheck, UserPlus, UsersRound, X } from 'lucide-react';
import type { User } from '@/types';
import { useAppStore } from '@/store/useAppStore';
import { api } from '@/lib/api';
import { cn, useDebounced } from '@/lib/utils';
import { Avatar, Modal, Spinner } from '@/components/ui';

export default function NewChatModal({
  open,
  onClose,
  onCreateGroup,
  onOpenProfile,
}: {
  open: boolean;
  onClose: () => void;
  onCreateGroup: () => void;
  onOpenProfile: (username: string) => void;
}) {
  const navigate = useNavigate();
  const toast = useAppStore((s) => s.toast);
  const createDirect = useAppStore((s) => s.createDirect);
  const sendFriendRequest = useAppStore((s) => s.sendFriendRequest);
  const respondRequest = useAppStore((s) => s.respondRequest);

  const [query, setQuery] = useState('');
  const debounced = useDebounced(query, 280);
  const [results, setResults] = useState<User[]>([]);
  const [recent, setRecent] = useState<User[]>([]);
  const [suggestions, setSuggestions] = useState<User[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [localState, setLocalState] = useState<Record<string, { isContact?: boolean; requestDirection?: 'incoming' | 'outgoing' | null; requestId?: string | null }>>({});
  const requestSeq = useRef(0);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setResults([]);
    setLocalState({});
    let alive = true;
    Promise.allSettled([
      api<{ users: User[] }>('/api/users/recent'),
      api<{ users: User[] }>('/api/users/suggestions'),
    ]).then(([r, s]) => {
      if (!alive) return;
      if (r.status === 'fulfilled') setRecent(r.value.users);
      if (s.status === 'fulfilled') setSuggestions(s.value.users);
    });
    return () => {
      alive = false;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const q = debounced.trim();
    if (!q) {
      setResults([]);
      setLoading(false);
      return;
    }
    const seq = ++requestSeq.current;
    setLoading(true);
    api<{ users: User[] }>(`/api/users/search?q=${encodeURIComponent(q)}`)
      .then((res) => {
        if (seq === requestSeq.current) setResults(res.users);
      })
      .catch(() => {
        if (seq === requestSeq.current) setResults([]);
      })
      .finally(() => {
        if (seq === requestSeq.current) setLoading(false);
      });
  }, [debounced, open]);

  const mergeUser = (u: User): User => ({ ...u, ...(localState[u.id] || {}) });

  const openChat = async (user: User) => {
    setBusyId(user.id);
    try {
      const conv = await createDirect(user.id);
      if (conv) {
        onClose();
        navigate(`/app/chats/${conv.id}`);
      }
    } finally {
      setBusyId(null);
    }
  };

  const addFriend = async (user: User) => {
    setBusyId(user.id);
    try {
      const res = await sendFriendRequest({ userId: user.id });
      if (res) {
        setLocalState((prev) => ({
          ...prev,
          [user.id]: res.autoAccepted ? { isContact: true, requestDirection: null } : { requestDirection: 'outgoing' },
        }));
      }
    } finally {
      setBusyId(null);
    }
  };

  const acceptRequest = async (user: User) => {
    if (!user.requestId) return;
    setBusyId(user.id);
    try {
      await respondRequest(user.requestId, 'accept');
      setLocalState((prev) => ({ ...prev, [user.id]: { isContact: true, requestDirection: null } }));
    } finally {
      setBusyId(null);
    }
  };

  const renderRow = (raw: User) => {
    const user = mergeUser(raw);
    const busy = busyId === user.id;
    return (
      <li key={user.id} className="flex items-center gap-3 rounded-2xl px-2 py-2 transition hover:bg-surface2/70">
        <button type="button" onClick={() => onOpenProfile(user.username)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
          <Avatar name={user.name} src={user.avatarUrl} size={42} seed={user.username} showStatus online={user.online} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-bold text-ink">{user.name}</span>
            <span className="block truncate text-xs text-muted">
              @{user.username}
              {typeof user.mutualCount === 'number' && user.mutualCount > 0 && (
                <span className="text-muted"> · {user.mutualCount} mutual</span>
              )}
            </span>
          </span>
        </button>
        <div className="flex shrink-0 items-center gap-1.5">
          {user.isContact ? (
            <button type="button" className="btn-primary btn-sm" disabled={busy} onClick={() => void openChat(user)}>
              {busy ? <Spinner size={13} /> : <MessageCircle size={14} />} Message
            </button>
          ) : user.requestDirection === 'outgoing' ? (
            <span className="inline-flex items-center gap-1 rounded-lg bg-surface3 px-2.5 py-1.5 text-xs font-bold text-muted">
              <Clock size={13} /> Pending
            </span>
          ) : user.requestDirection === 'incoming' ? (
            <button type="button" className="btn-primary btn-sm" disabled={busy} onClick={() => void acceptRequest(user)}>
              {busy ? <Spinner size={13} /> : <UserCheck size={14} />} Accept
            </button>
          ) : (
            <button type="button" className="btn-secondary btn-sm" disabled={busy} onClick={() => void addFriend(user)}>
              {busy ? <Spinner size={13} /> : <UserPlus size={14} />} Add
            </button>
          )}
        </div>
      </li>
    );
  };

  const trimmed = query.trim();

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New conversation"
      subtitle="Find someone by name, username or email, or start a group with your contacts."
      size="lg"
      footer={
        <div className="flex w-full items-center justify-between gap-3">
          <p className="hidden text-xs text-muted sm:block">Friend requests need to be accepted before you can chat.</p>
          <button
            type="button"
            className="btn-secondary btn-sm"
            onClick={() => {
              onClose();
              onCreateGroup();
            }}
          >
            <UsersRound size={15} /> Create a group
          </button>
        </div>
      }
    >
      <div className="relative mb-4">
        <Search size={17} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search by name, @username or email…"
          className="input py-3 pl-10 pr-9"
          aria-label="Search people"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            className="absolute right-3 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-muted hover:bg-surface2 hover:text-ink"
            aria-label="Clear search"
          >
            <X size={14} />
          </button>
        )}
      </div>

      <div className="scroll-thin -mx-2 max-h-[46vh] overflow-y-auto px-2">
        {trimmed ? (
          loading ? (
            <div className="flex justify-center py-10">
              <Spinner size={22} className="text-primary" />
            </div>
          ) : results.length === 0 ? (
            <div className="py-10 text-center">
              <p className="text-sm font-semibold text-soft">No one found for “{trimmed}”</p>
              <p className="mt-1 text-xs leading-relaxed text-muted">
                Check the spelling, or invite them to Veyra with a link from the Invitations page.
              </p>
            </div>
          ) : (
            <ul className="space-y-0.5">{results.map(renderRow)}</ul>
          )
        ) : (
          <div className="space-y-5">
            {recent.length > 0 && (
              <section>
                <h3 className="mb-1.5 px-2 text-[11px] font-bold uppercase tracking-[0.14em] text-muted">Recently contacted</h3>
                <ul className="space-y-0.5">{recent.map(renderRow)}</ul>
              </section>
            )}
            {suggestions.length > 0 && (
              <section>
                <h3 className="mb-1.5 px-2 text-[11px] font-bold uppercase tracking-[0.14em] text-muted">People you may know</h3>
                <ul className="space-y-0.5">{suggestions.map(renderRow)}</ul>
              </section>
            )}
            {recent.length === 0 && suggestions.length === 0 && (
              <div className="py-10 text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-primary-soft text-primary">
                  <UserPlus size={22} />
                </div>
                <p className="mt-3 text-sm font-semibold text-soft">Search for someone to get started</p>
                <p className="mt-1 text-xs leading-relaxed text-muted">Try a name, a username or the email they signed up with.</p>
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
