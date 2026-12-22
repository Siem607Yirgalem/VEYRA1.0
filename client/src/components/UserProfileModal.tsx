import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BadgeCheck,
  CalendarDays,
  Flag,
  MessageCircle,
  Phone,
  ShieldBan,
  ShieldCheck,
  UserCheck,
  UserMinus,
  UserPlus,
  UserX,
  X,
} from 'lucide-react';
import { api, ApiClientError } from '@/lib/api';
import { useAppStore } from '@/store/useAppStore';
import { callManager } from '@/lib/callManager';
import type { User } from '@/types';
import { Avatar, ConfirmDialog, Modal, Spinner } from '@/components/ui';
import ReportModal, { type ReportTarget } from '@/components/ReportModal';
import { formatLastSeen } from '@/lib/utils';

export default function UserProfileModal({ username, onClose }: { username: string | null; onClose: () => void }) {
  const navigate = useNavigate();
  const me = useAppStore((s) => s.user);
  const toast = useAppStore((s) => s.toast);
  const sendFriendRequest = useAppStore((s) => s.sendFriendRequest);
  const respondRequest = useAppStore((s) => s.respondRequest);
  const cancelRequest = useAppStore((s) => s.cancelRequest);
  const removeContact = useAppStore((s) => s.removeContact);
  const blockUser = useAppStore((s) => s.blockUser);
  const unblockUser = useAppStore((s) => s.unblockUser);
  const createDirect = useAppStore((s) => s.createDirect);

  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<'block' | 'remove' | null>(null);
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);

  const load = useCallback(async () => {
    if (!username) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api<{ user: User }>(`/api/users/${encodeURIComponent(username)}`);
      setUser(res.user);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'We couldn’t load this profile.');
    } finally {
      setLoading(false);
    }
  }, [username]);

  useEffect(() => {
    if (!username) {
      setUser(null);
      setError(null);
      return;
    }
    setUser(null);
    void load();
  }, [username, load]);

  const run = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key);
    try {
      await fn();
      await load();
    } finally {
      setBusy(null);
    }
  };

  const openChat = async () => {
    if (!user) return;
    setBusy('message');
    try {
      const conv = await createDirect(user.id);
      if (conv) {
        onClose();
        navigate(`/app/chats/${conv.id}`);
      }
    } finally {
      setBusy(null);
    }
  };

  const startVoiceCall = async () => {
    if (!user) return;
    setBusy('call');
    try {
      const conv = await createDirect(user.id);
      if (conv) {
        onClose();
        void callManager.startCall(conv, 'VOICE');
      }
    } finally {
      setBusy(null);
    }
  };

  const isSelf = user && me && user.id === me.id;
  const name = user?.name || username || 'Profile';

  return (
    <>
      <Modal open={Boolean(username)} onClose={onClose} size="md" bodyClassName="!p-0" hideClose>
        <div className="relative">
        {loading && !user ? (
          <div className="relative flex flex-col items-center py-16">
            <button type="button" className="icon-btn absolute right-3 top-3" onClick={onClose} aria-label="Close">
              <X size={18} />
            </button>
            <Spinner size={24} className="text-primary" />
            <p className="mt-3 text-sm text-muted">Loading profile…</p>
          </div>
        ) : error || !user ? (
          <div className="relative flex flex-col items-center px-6 py-14 text-center">
            <button type="button" className="icon-btn absolute right-3 top-3" onClick={onClose} aria-label="Close">
              <X size={18} />
            </button>
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-danger-soft text-danger">
              <UserX size={26} />
            </div>
            <h3 className="mt-4 font-display text-lg font-bold text-ink">Profile unavailable</h3>
            <p className="mt-1.5 text-sm text-muted">{error || 'We couldn’t find that person.'}</p>
          </div>
        ) : (
          <div>
            <div className="relative h-24 brand-gradient">
              <button
                type="button"
                className="absolute right-3 top-3 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-black/20 text-white backdrop-blur transition hover:bg-black/35"
                onClick={onClose}
                aria-label="Close"
              >
                <X size={17} />
              </button>
              <div className="pointer-events-none absolute -right-6 -top-10 h-36 w-36 rounded-full bg-white/10 blur-xl" />
              <div className="pointer-events-none absolute bottom-2 right-24 h-14 w-14 rounded-full border border-white/20" />
            </div>
            <div className="px-6 pb-6">
              <div className="-mt-11 flex items-end justify-between gap-3">
                <div className="rounded-full border-4 border-surface bg-surface">
                  <Avatar name={user.name} src={user.avatarUrl} size={88} seed={user.username} />
                </div>
                <div className="flex flex-wrap justify-end gap-2 pb-1">
                  {user.blockedByMe ? (
                    <button
                      type="button"
                      className="btn-secondary btn-sm"
                      disabled={busy === 'unblock'}
                      onClick={() => void run('unblock', () => unblockUser(user.id))}
                    >
                      {busy === 'unblock' ? <Spinner size={14} /> : <ShieldCheck size={14} />} Unblock
                    </button>
                  ) : user.blockedMe ? null : (
                    <>
                      {user.isContact && (
                        <button type="button" className="btn-secondary btn-sm" disabled={busy === 'call'} onClick={() => void startVoiceCall()}>
                          {busy === 'call' ? <Spinner size={14} /> : <Phone size={14} />} Call
                        </button>
                      )}
                      <button type="button" className="btn-primary btn-sm" disabled={busy === 'message'} onClick={() => void openChat()}>
                        {busy === 'message' ? <Spinner size={14} /> : <MessageCircle size={14} />} Message
                      </button>
                    </>
                  )}
                </div>
              </div>

              <div className="mt-4">
                <h2 className="flex items-center gap-2 font-display text-xl font-bold tracking-[-0.02em] text-ink">
                  {user.name}
                  {user.emailVerified && <BadgeCheck size={18} className="text-primary" aria-label="Verified email" />}
                </h2>
                <p className="mt-0.5 text-sm font-medium text-muted">@{user.username}</p>
                {!isSelf && (
                  <p className="mt-2 flex items-center gap-2 text-xs font-semibold text-soft">
                    <span className={user.online ? 'h-2 w-2 rounded-full bg-success' : 'h-2 w-2 rounded-full bg-muted'} />
                    {formatLastSeen(user.lastSeenAt, user.online)}
                    {typeof user.mutualCount === 'number' && user.mutualCount > 0 && (
                      <span className="font-medium text-muted">· {user.mutualCount} mutual {user.mutualCount === 1 ? 'contact' : 'contacts'}</span>
                    )}
                  </p>
                )}
                {user.bio && <p className="mt-3 rounded-2xl bg-surface2 px-4 py-3 text-sm leading-relaxed text-soft">{user.bio}</p>}
                {user.createdAt && (
                  <p className="mt-3 flex items-center gap-1.5 text-xs text-muted">
                    <CalendarDays size={13} /> Joined {new Date(user.createdAt).toLocaleDateString([], { month: 'long', year: 'numeric' })}
                  </p>
                )}
              </div>

              {!isSelf && (
                <div className="mt-5 space-y-2.5">
                  {user.blockedByMe ? (
                    <p className="rounded-xl bg-warning-soft px-3.5 py-2.5 text-xs font-medium leading-relaxed text-warning">
                      You’ve blocked @{user.username}. Unblock them to message or add them again.
                    </p>
                  ) : user.blockedMe ? (
                    <p className="rounded-xl bg-surface2 px-3.5 py-2.5 text-xs font-medium leading-relaxed text-muted">
                      You can’t message @{user.username} right now. You can still report the profile if something’s wrong.
                    </p>
                  ) : user.isContact ? (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        className="btn-secondary btn-sm"
                        onClick={() => setConfirm('remove')}
                        disabled={busy === 'remove'}
                      >
                        <UserMinus size={14} /> Remove contact
                      </button>
                      <button type="button" className="btn-secondary btn-sm" onClick={() => setConfirm('block')} disabled={busy === 'block'}>
                        <ShieldBan size={14} /> Block
                      </button>
                      <button
                        type="button"
                        className="btn-ghost btn-sm text-danger hover:bg-danger-soft hover:text-danger"
                        onClick={() => setReportTarget({ type: 'USER', userId: user.id, name: user.name })}
                      >
                        <Flag size={14} /> Report
                      </button>
                    </div>
                  ) : user.requestDirection === 'outgoing' ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="badge badge-warning px-2.5 py-1">Request pending</span>
                      <button
                        type="button"
                        className="btn-secondary btn-sm"
                        disabled={busy === 'cancel'}
                        onClick={() => user.requestId && void run('cancel', () => cancelRequest(user.requestId!))}
                      >
                        {busy === 'cancel' ? <Spinner size={14} /> : <UserX size={14} />} Cancel request
                      </button>
                    </div>
                  ) : user.requestDirection === 'incoming' ? (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        className="btn-primary btn-sm"
                        disabled={busy === 'accept'}
                        onClick={() => user.requestId && void run('accept', () => respondRequest(user.requestId!, 'accept'))}
                      >
                        {busy === 'accept' ? <Spinner size={14} /> : <UserCheck size={14} />} Accept request
                      </button>
                      <button
                        type="button"
                        className="btn-secondary btn-sm"
                        disabled={busy === 'reject'}
                        onClick={() => user.requestId && void run('reject', () => respondRequest(user.requestId!, 'reject'))}
                      >
                        Decline
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        className="btn-primary btn-sm"
                        disabled={busy === 'add'}
                        onClick={() => void run('add', () => sendFriendRequest({ userId: user.id }))}
                      >
                        {busy === 'add' ? <Spinner size={14} /> : <UserPlus size={14} />} Add friend
                      </button>
                      <button type="button" className="btn-secondary btn-sm" onClick={() => setConfirm('block')} disabled={busy === 'block'}>
                        <ShieldBan size={14} /> Block
                      </button>
                      <button
                        type="button"
                        className="btn-ghost btn-sm text-danger hover:bg-danger-soft hover:text-danger"
                        onClick={() => setReportTarget({ type: 'USER', userId: user.id, name: user.name })}
                      >
                        <Flag size={14} /> Report
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
        </div>
      </Modal>

      <ConfirmDialog
        open={confirm === 'block'}
        title={`Block @${user?.username || ''}?`}
        message="They won’t be able to message you, call you or find your profile, and any friendship between you will be removed."
        confirmLabel="Block"
        danger
        loading={busy === 'block'}
        onClose={() => setConfirm(null)}
        onConfirm={async () => {
          if (!user) return;
          await run('block', () => blockUser(user.id));
          setConfirm(null);
          toast(`@${user.username} has been blocked`, 'success');
        }}
      />
      <ConfirmDialog
        open={confirm === 'remove'}
        title="Remove contact?"
        message={`${name} will be removed from your contacts. You can always send a new friend request later.`}
        confirmLabel="Remove"
        danger
        loading={busy === 'remove'}
        onClose={() => setConfirm(null)}
        onConfirm={async () => {
          if (!user) return;
          await run('remove', () => removeContact(user.id));
          setConfirm(null);
        }}
      />
      <ReportModal target={reportTarget} onClose={() => setReportTarget(null)} />
    </>
  );
}
