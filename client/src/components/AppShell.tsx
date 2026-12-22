import { useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useMatch, useNavigate } from 'react-router-dom';
import {
  Gift,
  LogOut,
  MessageSquareText,
  Moon,
  Phone,
  Settings as SettingsIcon,
  ShieldCheck,
  Sun,
  UsersRound,
} from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { Avatar, Brand, LogoMark } from '@/components/ui';
import { Popover } from '@/components/Popover';
import NotificationsPanel, { NotificationsBell } from '@/components/NotificationsPanel';
import CallOverlay from '@/components/CallOverlay';
import { cn } from '@/lib/utils';

interface NavItem {
  to: string;
  label: string;
  icon: typeof MessageSquareText;
  end?: boolean;
  badge?: number;
}

function useNavItems(): NavItem[] {
  const unread = useAppStore((s) => s.conversations.reduce((sum, c) => sum + (c.unreadCount || 0), 0));
  const requestCount = useAppStore((s) => s.requests.incoming.length);
  const role = useAppStore((s) => s.user?.role);
  const items: NavItem[] = [
    { to: '/app/chats', label: 'Chats', icon: MessageSquareText, badge: unread },
    { to: '/app/contacts', label: 'Contacts', icon: UsersRound, badge: requestCount },
    { to: '/app/calls', label: 'Calls', icon: Phone },
    { to: '/app/invitations', label: 'Invites', icon: Gift },
    { to: '/app/settings', label: 'Settings', icon: SettingsIcon },
  ];
  if (role === 'ADMIN' || role === 'MODERATOR') {
    items.push({ to: '/app/admin', label: 'Admin', icon: ShieldCheck });
  }
  return items;
}

function NavBadge({ count, className }: { count?: number; className?: string }) {
  if (!count) return null;
  return (
    <span
      className={cn(
        'flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-accent px-1 text-[10px] font-bold leading-none text-white ring-2 ring-surface',
        className,
      )}
    >
      {count > 99 ? '99+' : count}
    </span>
  );
}

function DesktopRail() {
  const items = useNavItems();
  const theme = useAppStore((s) => s.theme);
  const setTheme = useAppStore((s) => s.setTheme);
  const user = useAppStore((s) => s.user);
  const logout = useAppStore((s) => s.logout);
  const navigate = useNavigate();
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);

  const signOut = async () => {
    setMenuAnchor(null);
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <aside className="hidden w-[86px] shrink-0 flex-col items-center border-r border-line bg-surface py-4 md:flex">
      <Link to="/app/chats" aria-label="Veyra home" className="transition active:scale-95">
        <LogoMark size={42} className="rounded-[14px] shadow-soft" />
      </Link>

      <nav className="mt-7 flex w-full flex-col items-center gap-1.5 px-2" aria-label="Main navigation">
        {items.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            className={({ isActive }) =>
              cn(
                'relative flex w-full flex-col items-center gap-1 rounded-2xl px-1 py-2.5 text-[10px] font-bold tracking-[0.01em] transition-all duration-150',
                isActive ? 'bg-primary-soft text-primary' : 'text-muted hover:bg-surface2 hover:text-ink',
              )
            }
          >
            <item.icon size={21} strokeWidth={2.1} />
            <span>{item.label}</span>
            <NavBadge count={item.badge} className="absolute right-1.5 top-1" />
          </NavLink>
        ))}
      </nav>

      <div className="mt-auto flex flex-col items-center gap-1.5">
        <NotificationsBell className="icon-btn" />
        <button
          type="button"
          className="icon-btn"
          onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
          aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
        >
          {theme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}
        </button>
        <button
          type="button"
          onClick={(e) => setMenuAnchor(menuAnchor ? null : e.currentTarget)}
          className="mt-1 rounded-full ring-2 ring-transparent transition hover:ring-primary/40"
          aria-label="Account menu"
        >
          <Avatar name={user?.name || 'You'} src={user?.avatarUrl} size={38} seed={user?.username} />
        </button>
      </div>

      <Popover anchor={menuAnchor} onClose={() => setMenuAnchor(null)} width={248} align="start" offset={10} ariaLabel="Account menu">
        <div className="flex items-center gap-3 px-2.5 py-2">
          <Avatar name={user?.name || 'You'} src={user?.avatarUrl} size={38} seed={user?.username} />
          <div className="min-w-0">
            <p className="truncate text-sm font-bold text-ink">{user?.name}</p>
            <p className="truncate text-xs text-muted">@{user?.username}</p>
          </div>
        </div>
        <div className="my-1 h-px bg-line" />
        <Link to="/app/settings" className="menu-item" onClick={() => setMenuAnchor(null)}>
          <SettingsIcon size={16} /> Settings
        </Link>
        {(user?.role === 'ADMIN' || user?.role === 'MODERATOR') && (
          <Link to="/app/admin" className="menu-item" onClick={() => setMenuAnchor(null)}>
            <ShieldCheck size={16} /> Admin dashboard
          </Link>
        )}
        <button type="button" className="menu-item text-danger hover:bg-danger-soft hover:text-danger" onClick={() => void signOut()}>
          <LogOut size={16} /> Sign out
        </button>
      </Popover>
    </aside>
  );
}

function MobileTopBar() {
  const theme = useAppStore((s) => s.theme);
  const setTheme = useAppStore((s) => s.setTheme);
  const user = useAppStore((s) => s.user);
  return (
    <header className="flex h-14 shrink-0 items-center justify-between border-b border-line bg-surface px-4 md:hidden">
      <Link to="/app/chats" aria-label="Veyra home">
        <Brand size={28} wordClassName="text-[19px]" />
      </Link>
      <div className="flex items-center gap-0.5">
        <NotificationsBell className="icon-btn" />
        <button
          type="button"
          className="icon-btn"
          onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
          aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
        >
          {theme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}
        </button>
        <Link to="/app/settings" className="ml-1 rounded-full" aria-label="Your profile and settings">
          <Avatar name={user?.name || 'You'} src={user?.avatarUrl} size={32} seed={user?.username} />
        </Link>
      </div>
    </header>
  );
}

function MobileBottomNav() {
  const items = useNavItems();
  return (
    <nav className="safe-bottom grid shrink-0 grid-cols-5 border-t border-line bg-surface md:hidden" aria-label="Primary navigation">
      {items
        .filter((i) => i.to !== '/app/admin')
        .map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            className={({ isActive }) =>
              cn(
                'relative flex flex-col items-center gap-0.5 py-2 text-[10px] font-bold transition-colors',
                isActive ? 'text-primary' : 'text-muted',
              )
            }
          >
            <span className="relative">
              <item.icon size={21} strokeWidth={2.1} />
              <NavBadge count={item.badge} className="absolute -right-2.5 -top-1.5 !h-4 !min-w-[16px] !px-1 !text-[9px] !ring-0" />
            </span>
            <span>{item.label}</span>
          </NavLink>
        ))}
    </nav>
  );
}

export default function AppShell() {
  const inChat = useMatch('/app/chats/:conversationId');
  const { pathname } = useLocation();
  // Scroll the page content back to the top when switching sections (not chats).
  const isChats = pathname.startsWith('/app/chats');

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-canvas">
      <DesktopRail />
      <div className="flex min-w-0 flex-1 flex-col">
        {!inChat && <MobileTopBar />}
        <main className={cn('relative min-h-0 flex-1 overflow-hidden', !isChats && 'scroll-thin overflow-y-auto')}>
          <Outlet />
        </main>
        {!inChat && <MobileBottomNav />}
      </div>
      <NotificationsPanel />
      <CallOverlay />
    </div>
  );
}
