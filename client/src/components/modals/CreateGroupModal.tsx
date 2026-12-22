import { useEffect, useMemo, useState } from 'react';
import { Check, Search, UsersRound } from 'lucide-react';
import type { Conversation } from '@/types';
import { useAppStore } from '@/store/useAppStore';
import { cn } from '@/lib/utils';
import { Avatar, Modal, Spinner } from '@/components/ui';

export default function CreateGroupModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (conversation: Conversation) => void;
}) {
  const contacts = useAppStore((s) => s.contacts);
  const contactsLoaded = useAppStore((s) => s.contactsLoaded);
  const contactsLoading = useAppStore((s) => s.contactsLoading);
  const loadContacts = useAppStore((s) => s.loadContacts);
  const createGroup = useAppStore((s) => s.createGroup);
  const config = useAppStore((s) => s.config);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName('');
    setDescription('');
    setSelected([]);
    setQuery('');
    setError(null);
    void loadContacts(true);
  }, [open, loadContacts]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter((c) => c.name.toLowerCase().includes(q) || c.username.toLowerCase().includes(q));
  }, [contacts, query]);

  const toggle = (id: string) => setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const canSubmit = name.trim().length >= 2 && selected.length >= 1 && !busy;

  const submit = async () => {
    if (name.trim().length < 2) {
      setError('Give your group a name with at least 2 characters.');
      return;
    }
    if (selected.length === 0) {
      setError('Choose at least one person to join the group.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await createGroup({ name: name.trim(), description: description.trim() || undefined, memberIds: selected });
      if (res) {
        onClose();
        onCreated(res.conversation);
      }
    } finally {
      setBusy(false);
    }
  };

  const disabled = config?.allowGroupCreation === false;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Create a group"
      subtitle="Bring a few favourite people together. You can add more members and a photo after creating it."
      size="lg"
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className="btn-primary" onClick={() => void submit()} disabled={!canSubmit || disabled}>
            {busy ? <Spinner size={15} /> : <UsersRound size={15} />}
            {busy ? 'Creating…' : selected.length > 0 ? `Create group · ${selected.length} member${selected.length === 1 ? '' : 's'}` : 'Create group'}
          </button>
        </>
      }
    >
      {disabled ? (
        <div className="rounded-2xl border border-warning/30 bg-warning-soft px-4 py-3.5 text-sm font-medium leading-relaxed text-warning">
          Creating new groups is temporarily disabled by an administrator. You can still chat in groups you’re already part of.
        </div>
      ) : (
        <div className="space-y-4">
          {error && (
            <div className="rounded-xl border border-danger/25 bg-danger-soft px-3.5 py-2.5 text-sm font-medium text-danger" role="alert">
              {error}
            </div>
          )}
          <div>
            <label className="label" htmlFor="new-group-name">
              Group name
            </label>
            <input
              id="new-group-name"
              autoFocus
              className="input"
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Weekend Wanderers"
            />
          </div>
          <div>
            <label className="label" htmlFor="new-group-desc">
              Description <span className="normal-case tracking-normal text-muted">(optional)</span>
            </label>
            <textarea
              id="new-group-desc"
              className="input min-h-[64px] resize-none"
              maxLength={300}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What’s this group about?"
            />
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="label mb-0">Members</span>
              <span className="text-xs font-semibold text-primary">{selected.length} selected</span>
            </div>
            <div className="relative mb-2">
              <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search your contacts…" className="input py-2 pl-9 text-sm" />
            </div>
            <div className="scroll-thin -mx-1 max-h-[30vh] overflow-y-auto rounded-2xl border border-line bg-surface2/40 p-1.5">
              {contactsLoading && contacts.length === 0 ? (
                <div className="flex justify-center py-8">
                  <Spinner size={20} className="text-primary" />
                </div>
              ) : contacts.length === 0 ? (
                <p className="px-3 py-6 text-center text-sm leading-relaxed text-muted">
                  You don’t have any contacts yet. Head to the Contacts page to add friends first — then come back to create your group.
                </p>
              ) : filtered.length === 0 ? (
                <p className="px-3 py-6 text-center text-sm text-muted">No contacts match “{query.trim()}”.</p>
              ) : (
                <ul className="space-y-0.5">
                  {filtered.map((c) => {
                    const checked = selected.includes(c.id);
                    return (
                      <li key={c.id}>
                        <button
                          type="button"
                          onClick={() => toggle(c.id)}
                          className={cn('flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition', checked ? 'bg-primary-soft' : 'hover:bg-surface2')}
                        >
                          <span
                            className={cn(
                              'flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-md border transition',
                              checked ? 'border-primary bg-primary text-primary-contrast' : 'border-line-strong bg-surface',
                            )}
                          >
                            {checked && <Check size={12} strokeWidth={3} />}
                          </span>
                          <Avatar name={c.name} src={c.avatarUrl} size={36} seed={c.username} showStatus online={c.online} />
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
            {!contactsLoaded && !contactsLoading && contacts.length === 0 && (
              <p className="mt-2 text-xs text-muted">Tip: add friends from the Contacts page to invite them into groups.</p>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
