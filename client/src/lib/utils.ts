import { useEffect, useState } from 'react';

export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

export function uid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `id-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

const AVATAR_PALETTES: [string, string][] = [
  ['#5A4FEA', '#9B7BFF'],
  ['#FF7A59', '#FFB36B'],
  ['#0EA5A5', '#4ADED0'],
  ['#E5488A', '#FF8FB8'],
  ['#2F7BEA', '#66B3FF'],
  ['#D98A12', '#FFC65C'],
  ['#7C4DE0', '#C084FC'],
  ['#1F9D6B', '#6EE7B7'],
  ['#E05252', '#FF9A8B'],
  ['#3D5AFE', '#7C9BFF'],
];

export function avatarPalette(seed: string): [string, string] {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  return AVATAR_PALETTES[hash % AVATAR_PALETTES.length];
}

export function formatTime(iso: string | Date): string {
  const d = new Date(iso);
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function startOfDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

export function isSameDay(a: string | Date, b: string | Date): boolean {
  const da = new Date(a);
  const db = new Date(b);
  return da.getFullYear() === db.getFullYear() && da.getMonth() === db.getMonth() && da.getDate() === db.getDate();
}

export function formatListTime(iso: string | Date): string {
  const d = new Date(iso);
  const now = new Date();
  const diffDays = Math.round((startOfDay(now) - startOfDay(d)) / 86_400_000);
  if (diffDays <= 0) return formatTime(d);
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return d.toLocaleDateString([], { weekday: 'short' });
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export function formatDateSeparator(iso: string | Date): string {
  const d = new Date(iso);
  const now = new Date();
  const diffDays = Math.round((startOfDay(now) - startOfDay(d)) / 86_400_000);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  if (diffDays > 1 && diffDays < 7) return d.toLocaleDateString([], { weekday: 'long' });
  return d.toLocaleDateString([], { month: 'long', day: 'numeric', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
}

export function formatFullDate(iso: string | Date): string {
  return new Date(iso).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function formatLastSeen(iso: string | null | undefined, online?: boolean): string {
  if (online) return 'Online';
  if (!iso) return 'Offline';
  const d = new Date(iso);
  const now = new Date();
  const diff = now.getTime() - d.getTime();
  if (diff < 60_000) return 'Last seen just now';
  const diffDays = Math.round((startOfDay(now) - startOfDay(d)) / 86_400_000);
  if (diffDays === 0) return `Last seen today at ${formatTime(d)}`;
  if (diffDays === 1) return `Last seen yesterday at ${formatTime(d)}`;
  if (diffDays < 7) return `Last seen ${d.toLocaleDateString([], { weekday: 'long' })} at ${formatTime(d)}`;
  return `Last seen ${d.toLocaleDateString([], { month: 'short', day: 'numeric' })}`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / 1024 ** idx;
  return `${value >= 10 || idx === 0 ? Math.round(value) : value.toFixed(1)} ${units[idx]}`;
}

export function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  return `${m}:${String(sec).padStart(2, '0')}`;
}

export function formatCompact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 10_000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}K`;
  return n.toLocaleString();
}

export function extensionOf(fileName: string): string {
  const idx = fileName.lastIndexOf('.');
  return idx > 0 ? fileName.slice(idx + 1).toLowerCase() : '';
}

export function kindLabel(kind: string): string {
  switch (kind) {
    case 'IMAGE':
      return 'Photo';
    case 'VIDEO':
      return 'Video';
    case 'AUDIO':
      return 'Audio';
    default:
      return 'File';
  }
}

export function shouldGroupWithPrevious(
  prev: { senderId: string; createdAt: string; type: string } | undefined,
  curr: { senderId: string; createdAt: string; type: string },
): boolean {
  if (!prev) return false;
  if (prev.senderId !== curr.senderId || prev.type !== curr.type) return false;
  return Math.abs(new Date(curr.createdAt).getTime() - new Date(prev.createdAt).getTime()) < 4 * 60 * 1000;
}

export function useDebounced<T>(value: T, delay = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

export const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];

export const EMOJI_GROUPS: { label: string; emojis: string[] }[] = [
  {
    label: 'Smileys',
    emojis: ['😀', '😃', '😄', '😁', '😆', '😅', '🤣', '😂', '🙂', '🙃', '😉', '😊', '😇', '🥰', '😍', '🤩', '😘', '😗', '😚', '😋', '😛', '😜', '🤪', '🤨', '🧐', '🤓', '😎', '🥳', '😏', '😒', '😞', '😔', '😟', '😕', '🙁', '😣', '😖', '😫', '😩', '🥺', '😢', '😭', '😤', '😠', '😡', '🤯', '😳', '🥵', '🥶', '😱', '🤗', '🤭', '🤫', '🤔', '😬', '🙄', '😴', '🤤', '😪', '😵', '🤐', '🥴', '🤢', '🤮', '🤧', '😷', '🤒', '🤕'],
  },
  {
    label: 'Gestures',
    emojis: ['👋', '🤚', '✋', '🖖', '👌', '🤌', '✌️', '🤞', '🤟', '🤘', '🤙', '👈', '👉', '👆', '👇', '☝️', '👍', '👎', '✊', '👊', '🤛', '🤜', '👏', '🙌', '👐', '🤲', '🤝', '🙏', '💪', '🫶', '👀', '🫡', '🤝', '💅', '🙇', '🤷', '🤦'],
  },
  {
    label: 'Hearts',
    emojis: ['❤️', '🧡', '💛', '💚', '💙', '💜', '🖤', '🤍', '🤎', '💔', '❣️', '💕', '💞', '💓', '💗', '💖', '💘', '💝', '💟', '♥️', '💋', '💌', '🫂', '💐', '🌹'],
  },
  {
    label: 'Nature',
    emojis: ['🐶', '🐱', '🐭', '🐹', '🐰', '🦊', '🐻', '🐼', '🐨', '🐯', '🦁', '🐮', '🐷', '🐸', '🐵', '🐔', '🐧', '🐦', '🦄', '🐝', '🦋', '🐢', '🐙', '🦑', '🦀', '🐬', '🐳', '🌵', '🎄', '🌲', '🌴', '🌱', '🌿', '🍀', '🍁', '🌸', '🌼', '🌻', '🌞', '🌙', '⭐', '✨', '⚡', '🔥', '🌈', '☀️', '🌊'],
  },
  {
    label: 'Food',
    emojis: ['🍏', '🍎', '🍐', '🍊', '🍋', '🍌', '🍉', '🍇', '🍓', '🫐', '🍒', '🍑', '🥭', '🍍', '🥥', '🥝', '🍅', '🥑', '🥦', '🥕', '🌽', '🌶️', '🥒', '🍄', '🥐', '🥯', '🍞', '🥖', '🧀', '🥚', '🍳', '🥞', '🍔', '🍟', '🍕', '🌭', '🥪', '🌮', '🌯', '🥗', '🍜', '🍝', '🍣', '🍤', '🍱', '🍛', '🍦', '🍩', '🍪', '🎂', '🍰', '🍫', '🍿', '☕', '🍵', '🧋', '🥤', '🍺', '🥂'],
  },
  {
    label: 'Activities',
    emojis: ['⚽', '🏀', '🏈', '⚾', '🎾', '🏐', '🏉', '🎱', '🏓', '🏸', '🥊', '🥋', '⛳', '⛸️', '🎿', '🏂', '🏋️', '🤸', '⛹️', '🤺', '🏇', '🧘', '🏄', '🏊', '🚴', '🚵', '🎯', '🎮', '🕹️', '🎲', '🧩', '🎨', '🎭', '🎬', '🎤', '🎧', '🎸', '🥁', '🎹', '🎺', '🎻', '🎉', '🎊', '🎈', '🎁', '🏆', '🥇', '🎪'],
  },
  {
    label: 'Travel',
    emojis: ['🚗', '🚕', '🚙', '🚌', '🚎', '🏎️', '🚓', '🚑', '🚒', '🚐', '🚚', '🚜', '🛵', '🏍️', '🚲', '🛴', '🚂', '🚆', '🚇', '🚊', '✈️', '🛫', '🚀', '🛸', '🚁', '⛵', '🚤', '🛳️', '⛴️', '🗺️', '🗽', '🗼', '🏰', '🏝️', '🏖️', '⛰️', '🏔️', '🌋', '🏕️', '🏠', '🏡', '🏢', '🌃', '🌆', '🌉', '🎡', '🎢'],
  },
  {
    label: 'Objects',
    emojis: ['⌚', '📱', '💻', '⌨️', '🖥️', '🖨️', '🖱️', '💽', '💾', '💿', '📀', '📷', '📸', '📹', '🎥', '📞', '☎️', '📺', '📻', '🧭', '⏰', '⌛', '💡', '🔦', '🕯️', '🪔', '🧯', '🛢️', '💸', '💵', '💳', '🧾', '✉️', '📦', '📫', '📮', '📝', '✏️', '🖊️', '🖌️', '📚', '📖', '🔖', '🔗', '📎', '📌', '📍', '✂️', '🔒', '🔓', '🔑', '🛠️', '🧲', '🧪', '🔭', '🔬', '🩺', '💊'],
  },
  {
    label: 'Symbols',
    emojis: ['✅', '❌', '❎', '➕', '➖', '➗', '✖️', '💯', '💢', '💥', '💫', '💦', '💨', '🕳️', '💬', '💭', '🗯️', '♻️', '⚠️', '🚫', '❗', '❓', '❕', '❔', '‼️', '⁉️', '🔴', '🟠', '🟡', '🟢', '🔵', '🟣', '⚫', '⚪', '🟥', '🟧', '🟨', '🟩', '🟦', '🟪', '⬛', '⬜', '🔔', '🔕', '🎵', '🎶', '➡️', '⬅️', '⬆️', '⬇️', '🔄', '🔝', '🔙', '🔜', '🔚'],
  },
];

export function mentionRegex(): RegExp {
  return /(^|[^\w@])(@[a-zA-Z0-9_]{3,30})/g;
}
