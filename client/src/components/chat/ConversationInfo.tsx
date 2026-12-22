import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bell,
  BellOff,
  Camera,
  Check,
  Copy,
  Crown,
  Download,
  FileText,
  Gift,
  Image as ImageIcon,
  Link2,
  LogOut,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  Settings2,
  Shield,
  ShieldCheck,
  Trash2,
  UserMinus,
  UserPlus,
  UsersRound,
  X,
} from 'lucide-react';
import type { Conversation, GroupMember, InvitationItem, MediaItem } from '@/types';
import { useAppStore } from '@/store/useAppStore';
import { api, uploadSingleFile } from '@/lib/api';
import { cn, formatBytes, formatLastSeen, formatListTime, useDebounced } from '@/lib/utils';
import { Avatar, ConfirmDialog, ImageLightbox, Modal, Spinner, Toggle } from '@/components/ui';
import { Popover } from '@/components/Popover';

type GroupTab = 'members' | 'media' | 'invites' | 'settings';

function roleBadge(role: GroupMember['role']) {
  if (role === 'OWNER')
    return (
      <span className="badge badge-warning gap-1">
        <Crown size={10} /> Owner
      </span>
    );
  if (role === 'ADMIN')
    return (
      <span className="badge badge-primary gap-1">
        <Shield size={10} /> Admin
      </span>
    );
  return null;
}

export default function ConversationInfo({
  conversation,
  onClose,
  onOpenProfile,
}: {
  conversation: Conversation;
  onClose: () => void;
  onOpenProfile: (username: string) => void;
}) {
  const navigate = useNavigate();
  const me = useAppStore((s) => s.user);
  const toast = useAppStore((s) => s.toast);
  const updateConversationSettings = useAppStore((s) => s.updateConversationSettings);
  const refreshConversation = useAppStore((s) => s.refreshConversation);
  const removeConversationLocal = useAppStore((s) => s.removeConversationLocal);

  const isGroup = conversation.type === 'GROUP';
  const group = conversation.group;
  const myRole = conversation.role;
  const isAdmin = myRole === 'ADMIN' || myRole === 'OWNER';
  const isOwner = myRole === 'OWNER';
  const canEditInfo = isGroup && (isAdmin || !group?.onlyAdminsCanEdit);
  const canManageMembers = isGroup && (isAdmin || !group?.onlyAdminsCanAddMembers);
  const other = conversation.otherUser;

  const [tab, setTab] = useState<GroupTab>('members');
  const [members, setMembers] = useState<GroupMember[]>([]);
  const [membersLoading, setMembersLoading] = useState(false);
  const [memberQuery, setMemberQuery] = useState('');
  const debouncedMemberQuery = useDebounced(memberQuery, 150);

  const [media, setMedia] = useState<MediaItem[]>([]);
  const [mediaLoading, setMediaLoading] = useState(false);
  const [lightbox, setLightbox] = useState<{ url: string; alt: string } | null>(null);

  const [invites, setInvites] = useState<InvitationItem[]>([]);
  const [invitesLoading, setInvitesLoading] = useState(false);
  const [inviteBusy, setInviteBusy] = useState(false);

  const [editingInfo, setEditingInfo] = useState(false);
  const [nameDraft, setNameDraft] = useState(conversation.name);
  const [descDraft, setDescDraft] = useState(group?.description || '');
  const [savingInfo, setSavingInfo] = useState(false);

  const [avatarBusy, setAvatarBusy] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement>(null);

  const [addOpen, setAddOpen] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [leaveBusy, setLeaveBusy] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<GroupMember | null>(null);
  const [memberMenu, setMemberMenu] = useState<{ anchor: HTMLElement; member: GroupMember } | null>(null);
  const [roleBusy, setRoleBusy] = useState<string | null>(null);

  // Reset when switching conversations
  useEffect(() => {
    setTab('members');
    setEditingInfo(false);
    setMemberQuery('');
    setInvites([]);
    setNameDraft(conversation.name);
    setDescDraft(group?.description || '');
  }, [conversation.id]);

  useEffect(() => {
    if (!editingInfo) {
      setNameDraft(conversation.name);
      setDescDraft(group?.description || '');
    }
  }, [conversation.name, group?.description, editingInfo]);

  const loadMembers = useCallback(async () => {
    if (conversation.type !== 'GROUP' || !group) return;
    setMembersLoading(true);
    try {
      const res = await api<{ members: GroupMember[] }>(`/api/groups/${group.id}/members`);
      setMembers(res.members);
    } catch {
      // keep previous list
    } finally {
      setMembersLoading(false);
    }
  }, [conversation.type, group]);

  useEffect(() => {
    void loadMembers();
  }, [loadMembers, conversation.memberCount, conversation.name, conversation.avatarUrl]);

  useEffect(() => {
    let alive = true;
    setMediaLoading(true);
    api<{ items: MediaItem[] }>(`/api/conversations/${conversation.id}/media`)
      .then((res) => {
        if (alive) setMedia(res.items);
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setMediaLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [conversation.id]);

  const loadInvites = useCallback(async () => {
    if (conversation.type !== 'GROUP' || !group || !canManageMembers) return;
    setInvitesLoading(true);
    try {
      const res = await api<{ invites: InvitationItem[] }>(`/api/groups/${group.id}/invites`);
      setInvites(res.invites);
    } catch {
      setInvites([]);
    } finally {
      setInvitesLoading(false);
    }
  }, [conversation.type, group, canManageMembers]);

  useEffect(() => {
    if (tab === 'invites') void loadInvites();
  }, [tab, loadInvites]);

  const filteredMembers = useMemo(() => {
    const q = debouncedMemberQuery.trim().toLowerCase();
    if (!q) return members;
    return members.filter((m) => m.name.toLowerCase().includes(q) || m.username.toLowerCase().includes(q));
  }, [members, debouncedMemberQuery]);

  const images = media.filter((m) => m.kind === 'IMAGE');
  const files = media.filter((m) => m.kind !== 'IMAGE');

  const copyText = async (text: string, label = 'Copied to clipboard') => {
    try {
      await navigator.clipboard.writeText(text);
      toast(label, 'success');
    } catch {
      toast('Your browser blocked clipboard access.', 'error');
    }
  };

  // ── Group actions ─────────────────────────────────────────────
  const saveInfo = async () => {
    if (!group) return;
    const name = nameDraft.trim();
    if (name.length < 2) {
      toast('Group name must be at least 2 characters.', 'error');
      return;
    }
    setSavingInfo(true);
    try {
      await api(`/api/groups/${group.id}`, { method: 'PATCH', body: { name, description: descDraft.trim() || null } });
      await refreshConversation(conversation.id);
      setEditingInfo(false);
      toast('Group info updated', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not update the group', 'error');
    } finally {
      setSavingInfo(false);
    }
  };

  const changeAvatar = async (file: File | null) => {
    if (!file || !group) return;
    if (!file.type.startsWith('image/')) {
      toast('Choose an image file for the group photo.', 'error');
      return;
    }
    setAvatarBusy(true);
    try {
      await uploadSingleFile(`/api/groups/${group.id}/avatar`, file);
      await refreshConversation(conversation.id);
      toast('Group photo updated', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not update the group photo', 'error');
    } finally {
      setAvatarBusy(false);
    }
  };

  const updatePermission = async (patch: { onlyAdminsCanEdit?: boolean; onlyAdminsCanAddMembers?: boolean }) => {
    if (!group) return;
    try {
      await api(`/api/groups/${group.id}`, { method: 'PATCH', body: patch });
      await refreshConversation(conversation.id);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not update permissions', 'error');
    }
  };

  const toggleRole = async (member: GroupMember) => {
    if (!group) return;
    setMemberMenu(null);
    setRoleBusy(member.id);
    try {
      const nextRole = member.role === 'ADMIN' ? 'MEMBER' : 'ADMIN';
      await api(`/api/groups/${group.id}/members/${member.id}`, { method: 'PATCH', body: { role: nextRole } });
      await Promise.all([loadMembers(), refreshConversation(conversation.id)]);
      toast(nextRole === 'ADMIN' ? `${member.name} is now an admin` : `${member.name} is no longer an admin`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not change the role', 'error');
    } finally {
      setRoleBusy(null);
    }
  };

  const removeMember = async () => {
    if (!group || !removeTarget) return;
    const target = removeTarget;
    setRemoveTarget(null);
    try {
      await api(`/api/groups/${group.id}/members/${target.id}`, { method: 'DELETE' });
      await Promise.all([loadMembers(), refreshConversation(conversation.id)]);
      toast(`${target.name} was removed from the group`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not remove that member', 'error');
    }
  };

  const leaveGroup = async () => {
    if (!group) return;
    setLeaveBusy(true);
    try {
      await api(`/api/groups/${group.id}/leave`, { method: 'POST' });
      removeConversationLocal(conversation.id);
      toast('You left the group', 'success');
      navigate('/app/chats');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not leave the group', 'error');
    } finally {
      setLeaveBusy(false);
      setConfirmLeave(false);
    }
  };

  const createInvite = async () => {
    if (!group) return;
    setInviteBusy(true);
    try {
      const res = await api<{ invite: InvitationItem }>(`/api/groups/${group.id}/invites`, { method: 'POST' });
      setInvites((prev) => [res.invite, ...prev]);
      await copyText(res.invite.url, 'Invite link created and copied');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not create an invite link', 'error');
    } finally {
      setInviteBusy(false);
    }
  };

  const revokeInvite = async (inviteId: string) => {
    if (!group) return;
    try {
      await api(`/api/groups/${group.id}/invites/${inviteId}`, { method: 'DELETE' });
      setInvites((prev) => prev.filter((i) => i.id !== inviteId));
      toast('Invite link revoked', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not revoke the link', 'error');
    }
  };

  const tabs: { key: GroupTab; label: string; icon: typeof UsersRound; show: boolean }[] = [
    { key: 'members', label: 'Members', icon: UsersRound, show: true },
    { key: 'media', label: 'Media', icon: ImageIcon, show: true },
    { key: 'invites', label: 'Invites', icon: Gift, show: canManageMembers },
    { key: 'settings', label: 'Settings', icon: Settings2, show: isAdmin },
  ];

  return (
    <aside className="flex h-full w-full flex-col bg-surface xl:w-[360px] xl:shrink-0 xl:border-l xl:border-line">
      {/* Header */}
      <div className="flex h-[68px] shrink-0 items-center justify-between gap-2 border-b border-line px-4">
        <h2 className="font-display text-base font-bold text-ink">{isGroup ? 'Group info' : 'Contact info'}</h2>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close details">
          <X size={18} />
        </button>
      </div>

      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto">
        {/* ── Profile block ───────────────────────────────────── */}
        <div className="flex flex-col items-center px-5 pb-4 pt-6 text-center">
          <div className="relative">
            <Avatar
              name={conversation.name}
              src={isGroup ? conversation.avatarUrl : other?.avatarUrl || conversation.avatarUrl}
              size={92}
              seed={isGroup ? conversation.name : other?.username || conversation.name}
              rounded={isGroup ? '2xl' : 'full'}
              showStatus={!isGroup && Boolean(other)}
              online={other?.online}
            />
            {isGroup && canEditInfo && (
              <>
                <button
                  type="button"
                  onClick={() => avatarInputRef.current?.click()}
                  disabled={avatarBusy}
                  className="absolute -bottom-1 -right-1 flex h-8 w-8 items-center justify-center rounded-full border-2 border-surface bg-primary text-primary-contrast shadow-soft transition hover:bg-primary-strong disabled:opacity-60"
                  aria-label="Change group photo"
                  title="Change group photo"
                >
                  {avatarBusy ? <Spinner size={14} /> : <Camera size={15} />}
                </button>
                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0] || null;
                    e.target.value = '';
                    void changeAvatar(file);
                  }}
                />
              </>
            )}
          </div>

          {isGroup && editingInfo ? (
            <div className="mt-4 w-full space-y-3 text-left">
              <div>
                <label className="label" htmlFor="group-name-edit">
                  Group name
                </label>
                <input id="group-name-edit" className="input" value={nameDraft} maxLength={80} onChange={(e) => setNameDraft(e.target.value)} />
              </div>
              <div>
                <label className="label" htmlFor="group-desc-edit">
                  Description
                </label>
                <textarea
                  id="group-desc-edit"
                  className="input min-h-[72px] resize-none"
                  maxLength={300}
                  value={descDraft}
                  onChange={(e) => setDescDraft(e.target.value)}
                  placeholder="What’s this group about?"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" className="btn-secondary btn-sm" onClick={() => setEditingInfo(false)} disabled={savingInfo}>
                  Cancel
                </button>
                <button type="button" className="btn-primary btn-sm" onClick={() => void saveInfo()} disabled={savingInfo}>
                  {savingInfo ? <Spinner size={13} /> : <Check size={14} />} Save
                </button>
              </div>
            </div>
          ) : (
            <>
              <h3 className="mt-3 font-display text-xl font-bold tracking-[-0.02em] text-ink">{conversation.name}</h3>
              <p className="mt-0.5 text-sm font-medium text-muted">
                {isGroup ? `Group · ${conversation.memberCount} ${conversation.memberCount === 1 ? 'member' : 'members'}` : `@${other?.username || ''}`}
              </p>
              {!isGroup && other && (
                <p className="mt-1 text-xs font-medium text-muted">{formatLastSeen(other.lastSeenAt, other.online)}</p>
              )}
              {isGroup && group?.description && <p className="mt-3 text-sm leading-relaxed text-soft">{group.description}</p>}
              {!isGroup && other?.bio && <p className="mt-3 text-sm leading-relaxed text-soft">{other.bio}</p>}
              {isGroup && canEditInfo && (
                <button
                  type="button"
                  onClick={() => setEditingInfo(true)}
                  className="mt-3 inline-flex items-center gap-1.5 text-xs font-bold text-primary hover:underline"
                >
                  <Pencil size={12} /> Edit name &amp; description
                </button>
              )}
            </>
          )}

          {/* Quick toggles */}
          <div className="mt-5 grid w-full grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => void updateConversationSettings(conversation.id, { isMuted: !conversation.isMuted })}
              className={cn(
                'flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-bold transition',
                conversation.isMuted ? 'border-primary/40 bg-primary-soft text-primary' : 'border-line bg-surface2/60 text-soft hover:bg-surface2',
              )}
            >
              {conversation.isMuted ? <BellOff size={15} /> : <Bell size={15} />}
              {conversation.isMuted ? 'Muted' : 'Mute'}
            </button>
            <button
              type="button"
              onClick={() => void updateConversationSettings(conversation.id, { isPinned: !conversation.isPinned })}
              className={cn(
                'flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-bold transition',
                conversation.isPinned ? 'border-primary/40 bg-primary-soft text-primary' : 'border-line bg-surface2/60 text-soft hover:bg-surface2',
              )}
            >
              {conversation.isPinned ? <PinOff size={15} /> : <Pin size={15} />}
              {conversation.isPinned ? 'Unpin' : 'Pin chat'}
            </button>
          </div>

          {!isGroup && other && (
            <div className="mt-2 grid w-full grid-cols-2 gap-2">
              <button type="button" className="btn-secondary btn-sm" onClick={() => onOpenProfile(other.username)}>
                View profile
              </button>
              <button
                type="button"
                className="btn-secondary btn-sm"
                onClick={() => copyText(`@${other.username}`, 'Username copied')}
              >
                <Copy size={13} /> @{other.username}
              </button>
            </div>
          )}
        </div>

        {/* ── Group tabs ──────────────────────────────────────── */}
        {isGroup && (
          <div className="sticky top-0 z-10 border-y border-line bg-surface/95 px-3 py-2 backdrop-blur">
            <div className="grid gap-1 rounded-2xl bg-surface2 p-1" style={{ gridTemplateColumns: `repeat(${tabs.filter((t) => t.show).length}, minmax(0, 1fr))` }}>
              {tabs
                .filter((t) => t.show)
                .map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setTab(t.key)}
                    className={cn(
                      'flex items-center justify-center gap-1.5 rounded-xl px-2 py-2 text-xs font-bold transition',
                      tab === t.key ? 'bg-surface text-ink shadow-soft' : 'text-muted hover:text-ink',
                    )}
                  >
                    <t.icon size={14} />
                    <span>{t.label}</span>
                  </button>
                ))}
            </div>
          </div>
        )}

        {/* ── Members tab ─────────────────────────────────────── */}
        {isGroup && tab === 'members' && (
          <div className="px-4 py-4">
            {canManageMembers && (
              <button type="button" className="btn-secondary mb-3 w-full" onClick={() => setAddOpen(true)}>
                <UserPlus size={16} /> Add members
              </button>
            )}
            {members.length > 6 && (
              <div className="relative mb-2">
                <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
                <input value={memberQuery} onChange={(e) => setMemberQuery(e.target.value)} placeholder="Search members…" className="input py-2 pl-9 text-sm" />
              </div>
            )}
            {membersLoading && members.length === 0 ? (
              <div className="flex justify-center py-8">
                <Spinner size={20} className="text-primary" />
              </div>
            ) : (
              <ul className="space-y-0.5">
                {filteredMembers.map((m) => {
                  const canRemove = (isAdmin && m.role !== 'OWNER' && m.id !== me?.id) || (isAdmin && m.id !== me?.id);
                  const canToggleRole = isOwner && m.role !== 'OWNER' && m.id !== me?.id;
                  const showMenu = canRemove || canToggleRole;
                  return (
                    <li key={m.id} className="flex items-center gap-2.5 rounded-xl px-1.5 py-1.5 transition hover:bg-surface2/70">
                      <button type="button" onClick={() => onOpenProfile(m.username)} className="flex min-w-0 flex-1 items-center gap-2.5 text-left">
                        <Avatar name={m.name} src={m.avatarUrl} size={38} seed={m.username} showStatus online={m.online} />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-1.5">
                            <span className="truncate text-sm font-semibold text-ink">
                              {m.name}
                              {m.id === me?.id && <span className="font-medium text-muted"> (you)</span>}
                            </span>
                            {roleBadge(m.role)}
                          </span>
                          <span className="block truncate text-xs text-muted">@{m.username}</span>
                        </span>
                      </button>
                      {showMenu && (
                        <button
                          type="button"
                          className="icon-btn-sm"
                          disabled={roleBusy === m.id}
                          onClick={(e) => setMemberMenu(memberMenu?.member.id === m.id ? null : { anchor: e.currentTarget, member: m })}
                          aria-label={`Manage ${m.name}`}
                        >
                          {roleBusy === m.id ? <Spinner size={14} /> : <span className="text-[15px] font-bold leading-none tracking-tighter">···</span>}
                        </button>
                      )}
                    </li>
                  );
                })}
                {filteredMembers.length === 0 && <p className="py-6 text-center text-sm text-muted">No members match that search.</p>}
              </ul>
            )}
            <div className="mt-5 border-t border-line pt-4">
              <button type="button" className="btn-danger-soft w-full" onClick={() => setConfirmLeave(true)}>
                <LogOut size={16} /> Leave group
              </button>
              {isOwner && (
                <p className="mt-2 text-center text-[11px] leading-relaxed text-muted">
                  You’re the owner. If you leave, ownership passes to another admin or the longest-standing member.
                </p>
              )}
            </div>
          </div>
        )}

        {/* ── Media tab (groups) ──────────────────────────────── */}
        {isGroup && tab === 'media' && (
          <div className="px-4 py-4">
            <MediaSection media={media} loading={mediaLoading} images={images} files={files} onOpenImage={(url, alt) => setLightbox({ url, alt })} />
          </div>
        )}

        {/* ── Invites tab ─────────────────────────────────────── */}
        {isGroup && tab === 'invites' && (
          <div className="px-4 py-4">
            <p className="text-xs leading-relaxed text-muted">
              Invite links let anyone join this group. Links expire after 7 days and can be used up to 100 times.
            </p>
            <button type="button" className="btn-primary mt-3 w-full" onClick={() => void createInvite()} disabled={inviteBusy}>
              {inviteBusy ? <Spinner size={15} /> : <Plus size={16} />} Create invite link
            </button>
            {invitesLoading && invites.length === 0 ? (
              <div className="flex justify-center py-6">
                <Spinner size={18} className="text-primary" />
              </div>
            ) : invites.length === 0 ? (
              <p className="mt-5 rounded-2xl border border-dashed border-line px-4 py-5 text-center text-xs leading-relaxed text-muted">
                No active invite links yet. Create one and share it with friends.
              </p>
            ) : (
              <ul className="mt-4 space-y-2">
                {invites.map((inv) => (
                  <li key={inv.id} className="rounded-2xl border border-line bg-surface2/60 p-3">
                    <div className="flex items-center gap-2">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary">
                        <Link2 size={15} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-bold text-ink">{inv.url}</p>
                        <p className="text-[11px] text-muted">
                          {inv.uses}/{inv.maxUses ?? '∞'} uses{inv.expiresAt ? ` · expires ${formatListTime(inv.expiresAt)}` : ''}
                        </p>
                      </div>
                      <button type="button" className="icon-btn-sm" onClick={() => void copyText(inv.url, 'Invite link copied')} aria-label="Copy invite link" title="Copy link">
                        <Copy size={15} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn-sm hover:bg-danger-soft hover:text-danger"
                        onClick={() => void revokeInvite(inv.id)}
                        aria-label="Revoke invite link"
                        title="Revoke"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* ── Settings tab ────────────────────────────────────── */}
        {isGroup && tab === 'settings' && (
          <div className="space-y-4 px-4 py-4">
            <div className="flex items-start justify-between gap-3 rounded-2xl border border-line bg-surface2/60 p-3.5">
              <div>
                <p className="text-sm font-bold text-ink">Restrict editing</p>
                <p className="mt-0.5 text-xs leading-relaxed text-muted">Only admins can change the group’s name, description and photo.</p>
              </div>
              <Toggle
                checked={Boolean(group?.onlyAdminsCanEdit)}
                onChange={(next) => void updatePermission({ onlyAdminsCanEdit: next })}
                label="Only admins can edit group info"
              />
            </div>
            <div className="flex items-start justify-between gap-3 rounded-2xl border border-line bg-surface2/60 p-3.5">
              <div>
                <p className="text-sm font-bold text-ink">Restrict adding members</p>
                <p className="mt-0.5 text-xs leading-relaxed text-muted">Only admins can add people and create invite links.</p>
              </div>
              <Toggle
                checked={Boolean(group?.onlyAdminsCanAddMembers)}
                onChange={(next) => void updatePermission({ onlyAdminsCanAddMembers: next })}
                label="Only admins can add members"
              />
            </div>
            <p className="rounded-2xl bg-primary-soft/50 px-3.5 py-3 text-xs leading-relaxed text-soft">
              <ShieldCheck size={13} className="mr-1 inline text-primary" />
              As {isOwner ? 'the owner' : 'an admin'} you can add or remove members and manage invite links from the Members and Invites tabs.
            </p>
          </div>
        )}

        {/* ── Direct: shared media ────────────────────────────── */}
        {!isGroup && (
          <div className="border-t border-line px-4 py-4">
            <MediaSection media={media} loading={mediaLoading} images={images} files={files} onOpenImage={(url, alt) => setLightbox({ url, alt })} />
          </div>
        )}
      </div>

      <ImageLightbox src={lightbox?.url || null} alt={lightbox?.alt || ''} onClose={() => setLightbox(null)} />

      {/* Member actions popover */}
      <Popover anchor={memberMenu?.anchor || null} onClose={() => setMemberMenu(null)} width={216} ariaLabel="Member actions">
        {memberMenu && (
          <>
            {isOwner && memberMenu.member.role !== 'OWNER' && memberMenu.member.id !== me?.id && (
              <button type="button" className="menu-item" onClick={() => void toggleRole(memberMenu.member)}>
                {memberMenu.member.role === 'ADMIN' ? <UserMinus size={15} /> : <Shield size={15} />}
                {memberMenu.member.role === 'ADMIN' ? 'Dismiss as admin' : 'Make group admin'}
              </button>
            )}
            {isAdmin && memberMenu.member.role !== 'OWNER' && memberMenu.member.id !== me?.id && (
              <button
                type="button"
                className="menu-item text-danger hover:bg-danger-soft hover:text-danger"
                onClick={() => {
                  const target = memberMenu.member;
                  setMemberMenu(null);
                  setRemoveTarget(target);
                }}
              >
                <UserMinus size={15} /> Remove from group
              </button>
            )}
          </>
        )}
      </Popover>

      <ConfirmDialog
        open={confirmLeave}
        title="Leave this group?"
        message={
          isOwner
            ? 'You’ll stop receiving messages from this group. Ownership will pass to another admin or the longest-standing member.'
            : 'You’ll stop receiving messages from this group. You can only rejoin if someone adds you or shares an invite link.'
        }
        confirmLabel="Leave group"
        danger
        loading={leaveBusy}
        onClose={() => setConfirmLeave(false)}
        onConfirm={() => void leaveGroup()}
      />

      <ConfirmDialog
        open={Boolean(removeTarget)}
        title={`Remove ${removeTarget?.name || 'member'}?`}
        message="They’ll be removed from this group and won’t be able to see new messages."
        confirmLabel="Remove"
        danger
        onClose={() => setRemoveTarget(null)}
        onConfirm={() => void removeMember()}
      />

      {isGroup && group && addOpen && (
        <AddMembersModal
          groupId={group.id}
          conversationId={conversation.id}
          existingIds={members.map((m) => m.id)}
          onClose={() => setAddOpen(false)}
          onAdded={() => void loadMembers()}
        />
      )}
    </aside>
  );
}

function MediaSection({
  media,
  loading,
  images,
  files,
  onOpenImage,
}: {
  media: MediaItem[];
  loading: boolean;
  images: MediaItem[];
  files: MediaItem[];
  onOpenImage: (url: string, alt: string) => void;
}) {
  return (
    <div>
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted">Shared media</h3>
        <span className="text-[11px] font-semibold text-muted">{media.length} {media.length === 1 ? 'item' : 'items'}</span>
      </div>
      {loading && media.length === 0 ? (
        <div className="grid grid-cols-3 gap-1.5">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="skeleton aspect-square rounded-xl" />
          ))}
        </div>
      ) : media.length === 0 ? (
        <div className="flex flex-col items-center rounded-2xl border border-dashed border-line px-4 py-6 text-center">
          <ImageIcon size={22} className="text-muted" />
          <p className="mt-2 text-xs font-semibold text-soft">Nothing shared yet</p>
          <p className="mt-0.5 text-[11px] leading-relaxed text-muted">Photos, videos and files from this chat will appear here.</p>
        </div>
      ) : (
        <>
          {images.length > 0 && (
            <div className="grid grid-cols-3 gap-1.5">
              {images.map((img) => (
                <button
                  key={img.id}
                  type="button"
                  onClick={() => onOpenImage(img.url, img.fileName)}
                  className="group/img relative aspect-square overflow-hidden rounded-xl bg-surface3"
                  title={img.fileName}
                >
                  <img src={img.thumbnailUrl || img.url} alt={img.fileName} loading="lazy" className="h-full w-full object-cover transition duration-300 group-hover/img:scale-105" />
                </button>
              ))}
            </div>
          )}
          {files.length > 0 && (
            <ul className={cn('space-y-1.5', images.length > 0 && 'mt-3')}>
              {files.map((f) => (
                <li key={f.id}>
                  <a
                    href={`${f.url}?download=1`}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-2.5 rounded-xl border border-line bg-surface2/60 px-2.5 py-2 transition hover:bg-surface2"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-surface text-primary">
                      {f.kind === 'VIDEO' ? <ImageIcon size={16} /> : f.kind === 'AUDIO' ? <FileText size={16} /> : <FileText size={16} />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-bold text-ink">{f.fileName}</span>
                      <span className="block text-[11px] text-muted">
                        {formatBytes(f.size)} · {formatListTime(f.createdAt)}
                      </span>
                    </span>
                    <Download size={15} className="shrink-0 text-muted" />
                  </a>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

function AddMembersModal({
  groupId,
  conversationId,
  existingIds,
  onClose,
  onAdded,
}: {
  groupId: string;
  conversationId: string;
  existingIds: string[];
  onClose: () => void;
  onAdded: () => void;
}) {
  const contacts = useAppStore((s) => s.contacts);
  const contactsLoaded = useAppStore((s) => s.contactsLoaded);
  const loadContacts = useAppStore((s) => s.loadContacts);
  const refreshConversation = useAppStore((s) => s.refreshConversation);
  const toast = useAppStore((s) => s.toast);
  const [selected, setSelected] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!contactsLoaded) void loadContacts(true);
  }, [contactsLoaded, loadContacts]);

  const existing = useMemo(() => new Set(existingIds), [existingIds]);
  const available = useMemo(() => {
    const q = query.trim().toLowerCase();
    return contacts.filter((c) => !existing.has(c.id) && (!q || c.name.toLowerCase().includes(q) || c.username.toLowerCase().includes(q)));
  }, [contacts, existing, query]);

  const submit = async () => {
    if (selected.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/api/groups/${groupId}/members`, { method: 'POST', body: { userIds: selected } });
      toast(selected.length === 1 ? 'Member added to the group' : `${selected.length} members added to the group`, 'success');
      await refreshConversation(conversationId);
      onAdded();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add those members.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Add members"
      subtitle="Pick people from your contacts to bring into this group."
      size="md"
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className="btn-primary" onClick={() => void submit()} disabled={busy || selected.length === 0}>
            {busy ? <Spinner size={15} /> : <UserPlus size={15} />}
            {selected.length > 0 ? `Add ${selected.length}` : 'Add members'}
          </button>
        </>
      }
    >
      {error && <div className="mb-3 rounded-xl border border-danger/25 bg-danger-soft px-3.5 py-2.5 text-sm font-medium text-danger">{error}</div>}
      <div className="relative mb-3">
        <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search contacts…" className="input pl-10" autoFocus />
      </div>
      <div className="scroll-thin -mx-2 max-h-[44vh] overflow-y-auto px-2">
        {available.length === 0 ? (
          <p className="py-8 text-center text-sm leading-relaxed text-muted">
            {contacts.length === 0
              ? 'You don’t have any contacts yet. Add friends from the Contacts page first.'
              : 'Everyone in your contacts is already in this group.'}
          </p>
        ) : (
          <ul className="space-y-0.5">
            {available.map((c) => {
              const checked = selected.includes(c.id);
              return (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => setSelected((prev) => (prev.includes(c.id) ? prev.filter((x) => x !== c.id) : [...prev, c.id]))}
                    className={cn('flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition', checked ? 'bg-primary-soft/70' : 'hover:bg-surface2')}
                  >
                    <span
                      className={cn(
                        'flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-md border transition',
                        checked ? 'border-primary bg-primary text-primary-contrast' : 'border-line-strong bg-surface',
                      )}
                    >
                      {checked && <Check size={12} strokeWidth={3} />}
                    </span>
                    <Avatar name={c.name} src={c.avatarUrl} size={38} seed={c.username} showStatus online={c.online} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-ink">{c.name}</span>
                      <span className="block truncate text-xs text-muted">@{c.username}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Modal>
  );
}
