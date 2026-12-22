import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, Clock, Copy, Gift, Link2, MessageCircle, Search, Share2, UserCheck, UserPlus } from 'lucide-react';
import type { InvitationItem, User } from '@/types';
import { useAppStore } from '@/store/useAppStore';
import { api, ApiClientError } from '@/lib/api';
import { useDebounced } from '@/lib/utils';
import { Avatar, Modal, Spinner } from '@/components/ui';

export default function AddFriendModal({
  open,
  onClose,
  onOpenProfile,
}: {
  open: boolean;
  onClose: () => void;
  onOpenProfile: (username: string) => void;
}) {
  const me = useAppStore((s) => s.user);
  const toast = useAppStore((s) => s.toast);
  const sendFriendRequest = useAppStore((s) => s.sendFriendRequest);
  const respondRequest = useAppStore((s) => s.respondRequest);
  const createDirect = useAppStore((s) => s.createDirect);
  const navigate = useNavigate();

  const [query, setQuery] = useState('');
  const debounced = useDebounced(query, 280);
  const [results, setResults] = useState<User[]>([]);
  const [searching, setSearching] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [localState, setLocalState] = useState<Record<string, { isContact?: boolean; requestDirection?: 'incoming' | 'outgoing' | null }>>({});
  const [invite, setInvite] = useState<InvitationItem | null>(null);
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const seq = useRef(0);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setResults([]);
    setInvite(null);
    setInviteError(null);
    setLocalState({});
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const q = debounced.trim();
    if (!q) {
      setResults([]);
      setSearching(false);
      return;
    }
    const current = ++seq.current;
    setSearching(true);
    api<{ users: User[] }>(`/api/users/search?q=${encodeURIComponent(q)}`)
      .then((res) => {
        if (current === seq.current) setResults(res.users);
      })
      .catch(() => {
        if (current === seq.current) setResults([]);
      })
      .finally(() => {
        if (current === seq.current) setSearching(false);
      });
  }, [debounced, open]);

  const add = async (user: User) => {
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

  const accept = async (user: User) => {
    if (!user.requestId) return;
    setBusyId(user.id);
    try {
      await respondRequest(user.requestId, 'accept');
      setLocalState((prev) => ({ ...prev, [user.id]: { isContact: true, requestDirection: null } }));
    } finally {
      setBusyId(null);
    }
  };

  const message = async (user: User) => {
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

  const createInvite = async () => {
    setInviteBusy(true);
    setInviteError(null);
    try {
      const res = await api<{ invitation: InvitationItem }>('/api/invitations', { method: 'POST', body: {} });
      setInvite(res.invitation);
    } catch (err) {
      setInviteError(err instanceof ApiClientError ? err.message : 'Could not create an invite link.');
    } finally {
      setInviteBusy(false);
    }
  };

  const copyLink = async () => {
    if (!invite) return;
    try {
      await navigator.clipboard.writeText(invite.url);
      toast('Invite link copied', 'success');
    } catch {
      toast('Your browser blocked clipboard access.', 'error');
    }
  };

  const shareLink = async () => {
    if (!invite) return;
    const shareData = { title: 'Join me on Veyra', text: `Let’s chat on Veyra — here’s my invite link:`, url: invite.url };
    if (navigator.share) {
      try {
        await navigator.share(shareData);
        return;
      } catch {
        // user cancelled — fall through to copy
      }
    }
    await copyLink();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Add a friend"
      subtitle="Search for someone on Veyra by name, username or email — or invite them with a personal link."
      size="lg"
    >
      <div className="relative mb-3">
        <Search size={17} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search people…"
          className="input py-3 pl-10"
          aria-label="Search people"
        />
      </div>

      {query.trim() && (
        <div className="scroll-thin -mx-2 mb-4 max-h-[30vh] overflow-y-auto px-2">
          {searching ? (
            <div className="flex justify-center py-8">
              <Spinner size={20} className="text-primary" />
            </div>
          ) : results.length === 0 ? (
            <p className="py-8 text-center text-sm leading-relaxed text-muted">
              No one matches “{query.trim()}”. Try their exact @username, or invite them with a link below.
            </p>
          ) : (
            <ul className="space-y-0.5">
              {results.map((raw) => {
                const user = { ...raw, ...(localState[raw.id] || {}) };
                const busy = busyId === raw.id;
                return (
                  <li key={raw.id} className="flex items-center gap-3 rounded-2xl px-2 py-2 transition hover:bg-surface2/70">
                    <button type="button" onClick={() => onOpenProfile(raw.username)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                      <Avatar name={raw.name} src={raw.avatarUrl} size={42} seed={raw.username} showStatus online={raw.online} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-bold text-ink">{raw.name}</span>
                        <span className="block truncate text-xs text-muted">@{raw.username}</span>
                      </span>
                    </button>
                    {user.isContact ? (
                      <button type="button" className="btn-primary btn-sm" disabled={busy} onClick={() => void message(raw)}>
                        {busy ? <Spinner size={13} /> : <MessageCircle size={14} />} Message
                      </button>
                    ) : user.requestDirection === 'outgoing' ? (
                      <span className="inline-flex items-center gap-1 rounded-lg bg-surface3 px-2.5 py-1.5 text-xs font-bold text-muted">
                        <Clock size={13} /> Pending
                      </span>
                    ) : user.requestDirection === 'incoming' ? (
                      <button type="button" className="btn-primary btn-sm" disabled={busy} onClick={() => void accept(user)}>
                        {busy ? <Spinner size={13} /> : <UserCheck size={14} />} Accept
                      </button>
                    ) : (
                      <button type="button" className="btn-secondary btn-sm" disabled={busy} onClick={() => void add(raw)}>
                        {busy ? <Spinner size={13} /> : <UserPlus size={14} />} Add
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      <div className="rounded-2xl border border-line bg-surface2/60 p-4">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
            <Gift size={19} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold text-ink">Invite with a personal link</p>
            <p className="mt-0.5 text-xs leading-relaxed text-muted">
              Share this link with friends. When they join, you’ll be connected automatically. Your username is{' '}
              <span className="font-bold text-soft">@{me?.username}</span>.
            </p>
          </div>
        </div>

        {inviteError && <p className="mt-3 rounded-xl border border-danger/25 bg-danger-soft px-3 py-2 text-xs font-medium text-danger">{inviteError}</p>}

        {invite ? (
          <div className="mt-3 space-y-2.5">
            <div className="flex items-center gap-2 rounded-xl border border-line bg-surface px-3 py-2">
              <Link2 size={15} className="shrink-0 text-muted" />
              <input readOnly value={invite.url} className="min-w-0 flex-1 bg-transparent text-xs font-semibold text-soft outline-none" onFocus={(e) => e.currentTarget.select()} />
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-primary btn-sm" onClick={() => void copyLink()}>
                <Copy size={14} /> Copy link
              </button>
              <button type="button" className="btn-secondary btn-sm" onClick={() => void shareLink()}>
                <Share2 size={14} /> Share
              </button>
              <button type="button" className="btn-ghost btn-sm" onClick={() => void createInvite()} disabled={inviteBusy}>
                {inviteBusy ? <Spinner size={13} /> : <Check size={14} />} New link
              </button>
            </div>
            <p className="text-[11px] leading-relaxed text-muted">
              {invite.uses}/{invite.maxUses ?? '∞'} uses{invite.expiresAt ? ` · expires ${new Date(invite.expiresAt).toLocaleDateString()}` : ''}
            </p>
          </div>
        ) : (
          <button type="button" className="btn-secondary btn-sm mt-3" onClick={() => void createInvite()} disabled={inviteBusy}>
            {inviteBusy ? <Spinner size={14} /> : <Link2 size={14} />} Create invite link
          </button>
        )}
      </div>
    </Modal>
  );
}
