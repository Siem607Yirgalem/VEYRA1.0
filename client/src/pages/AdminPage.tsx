import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  BadgeCheck,
  Ban,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileText,
  Flag,
  HardDrive,
  Inbox,
  Info,
  Lock,
  LogOut,
  MessageSquareText,
  MoreHorizontal,
  Phone,
  RefreshCw,
  RotateCcw,
  Search,
  Server,
  Settings2,
  Shield,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  UserCog,
  UserRound,
  UserX,
  UsersRound,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import type { Role, User } from '@/types';
import { useAppStore } from '@/store/useAppStore';
import { api } from '@/lib/api';
import { cn, formatBytes, formatCompact, formatFullDate, formatListTime, useDebounced } from '@/lib/utils';
import { Avatar, EmptyState, Modal, Spinner, Toggle } from '@/components/ui';
import { Popover } from '@/components/Popover';

/* ───────────────────────────── Types ───────────────────────────── */

interface AdminStats {
  users: { total: number; active: number; suspended: number; deactivated: number; verified: number; new7d: number; online: number };
  messages: { total: number; today: number };
  conversations: { direct: number; groups: number; total: number };
  calls: { total: number; today: number };
  reports: { open: number; total: number };
  friendRequests: { pending: number };
  files: { count: number; totalBytes: number; byPurpose: { purpose: string; count: number; bytes: number }[] };
}

interface AdminHealth {
  status: 'operational' | 'degraded';
  databaseLatencyMs: number;
  uptimeSeconds: number;
  memoryUsedMb: number;
  nodeVersion: string;
  environment: string;
  storageDriver: string;
  storageHealthy: boolean;
  mailMode: string;
  pushConfigured: boolean;
  redisConfigured: boolean;
  clamavConfigured: boolean;
  socketConnections: number;
}

interface SeriesPoint {
  date: string;
  users: number;
  messages: number;
}

interface OverviewData {
  stats: AdminStats;
  health: AdminHealth;
  series: SeriesPoint[];
}

type AdminUserStatus = 'ACTIVE' | 'SUSPENDED' | 'DEACTIVATED';

interface AdminUser {
  id: string;
  name: string;
  username: string;
  email: string;
  bio: string | null;
  role: Role;
  status: AdminUserStatus;
  emailVerified: boolean;
  emailVerifiedAt: string | null;
  avatarUrl: string | null;
  createdAt: string;
  lastSeenAt: string | null;
  online: boolean;
  messageCount: number;
  fileCount: number;
  storageBytes: number;
}

interface UsersResponse {
  users: AdminUser[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

interface ReportPerson {
  id: string;
  name: string;
  username: string;
  avatarUrl: string | null;
}

interface AdminReport {
  id: string;
  targetType: 'USER' | 'MESSAGE';
  reason: string;
  details: string | null;
  status: 'OPEN' | 'RESOLVED' | 'DISMISSED';
  createdAt: string;
  reviewedAt: string | null;
  resolutionNote: string | null;
  reporter: ReportPerson;
  reviewer: (ReportPerson & { role?: Role }) | null;
  targetUser: ReportPerson | null;
  message: {
    id: string;
    content: string | null;
    type: 'TEXT' | 'SYSTEM';
    deletedAt: string | null;
    createdAt: string;
    sender: ReportPerson;
    conversationId: string;
    conversationName: string;
  } | null;
}

interface ReportsResponse {
  reports: AdminReport[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

interface PlatformSettings {
  registrationEnabled: boolean;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  maxUploadMb: number;
  allowGroupCreation: boolean;
  groupCallsEnabled: boolean;
}

interface SecurityEventItem {
  id: string;
  type: string;
  severity: 'INFO' | 'WARNING' | 'CRITICAL';
  ipAddress: string | null;
  userAgent: string | null;
  metadata: unknown;
  createdAt: string;
  user: { id: string; name: string; username: string } | null;
  actor: { id: string; name: string; username: string } | null;
}

interface SecurityEventsResponse {
  events: SecurityEventItem[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

interface StorageResponse {
  total: { count: number; bytes: number };
  byPurpose: { purpose: string; count: number; bytes: number }[];
  topOwners: { owner: { id: string; name: string; username: string }; count: number; bytes: number }[];
  recentFiles: {
    id: string;
    name: string;
    mimeType: string;
    size: number;
    purpose: string;
    createdAt: string;
    owner: { id: string; name: string; username: string };
  }[];
}

type AdminTab = 'overview' | 'users' | 'reports' | 'storage' | 'security' | 'settings';

const ADMIN_TABS: { key: AdminTab; label: string; icon: LucideIcon }[] = [
  { key: 'overview', label: 'Overview', icon: Activity },
  { key: 'users', label: 'Members', icon: UsersRound },
  { key: 'reports', label: 'Reports', icon: Flag },
  { key: 'storage', label: 'Storage', icon: HardDrive },
  { key: 'security', label: 'Security log', icon: ShieldAlert },
  { key: 'settings', label: 'Platform settings', icon: Settings2 },
];

/* ───────────────────────────── Helpers ───────────────────────────── */

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

function formatUptime(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const days = Math.floor(s / 86400);
  const hours = Math.floor((s % 86400) / 3600);
  const minutes = Math.floor((s % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${s % 60}s`;
  return `${s}s`;
}

function formatDateShort(iso: string): string {
  return new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
}

function formatEventType(type: string): string {
  const text = type.toLowerCase().replace(/_/g, ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const ROLE_LABEL: Record<Role, string> = {
  USER: 'a member',
  MODERATOR: 'a moderator',
  ADMIN: 'an administrator',
};

const ROLE_OPTIONS: { value: Role; label: string; description: string }[] = [
  { value: 'USER', label: 'Member', description: 'Chat, call and manage their own contacts.' },
  { value: 'MODERATOR', label: 'Moderator', description: 'Review reports and moderate member accounts.' },
  { value: 'ADMIN', label: 'Administrator', description: 'Full access, including platform settings and roles.' },
];

const PURPOSE_LABELS: Record<string, string> = {
  AVATAR: 'Profile photos',
  GROUP_AVATAR: 'Group photos',
  ATTACHMENT: 'Message attachments',
};

function purposeLabel(purpose: string): string {
  return PURPOSE_LABELS[purpose] || formatEventType(purpose);
}

const TONES: Record<string, string> = {
  primary: 'bg-primary-soft text-primary',
  accent: 'bg-accent-soft text-accent',
  success: 'bg-success-soft text-success',
  warning: 'bg-warning-soft text-warning',
  danger: 'bg-danger-soft text-danger',
};

/* ───────────────────────────── Shared UI ───────────────────────────── */

function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="surface-card flex flex-col items-center justify-center px-6 py-12 text-center">
      <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-danger-soft text-danger">
        <AlertTriangle size={22} />
      </span>
      <p className="mt-3 text-sm font-semibold text-ink">{message}</p>
      <button type="button" className="btn-secondary btn-sm mt-4" onClick={onRetry}>
        <RefreshCw size={14} /> Try again
      </button>
    </div>
  );
}

function ListSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="space-y-2.5">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="skeleton h-16 w-full" />
      ))}
    </div>
  );
}

function Pagination({
  page,
  totalPages,
  total,
  noun,
  onPage,
}: {
  page: number;
  totalPages: number;
  total: number;
  noun: string;
  onPage: (page: number) => void;
}) {
  if (total === 0) return null;
  return (
    <div className="mt-4 flex flex-col items-center justify-between gap-2 sm:flex-row">
      <p className="text-xs text-muted">
        Page {page} of {Math.max(1, totalPages)} · {total.toLocaleString()} {noun}
      </p>
      <div className="flex items-center gap-1.5">
        <button type="button" className="btn-secondary btn-sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          <ChevronLeft size={14} /> Previous
        </button>
        <button type="button" className="btn-secondary btn-sm" disabled={page >= totalPages} onClick={() => onPage(page + 1)}>
          Next <ChevronRight size={14} />
        </button>
      </div>
    </div>
  );
}

function StatCard({
  icon: Icon,
  label,
  value,
  hint,
  tone = 'primary',
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  hint?: string;
  tone?: keyof typeof TONES;
  onClick?: () => void;
}) {
  const body = (
    <>
      <div className="flex items-center justify-between gap-3">
        <span className={cn('flex h-10 w-10 items-center justify-center rounded-xl', TONES[tone] || TONES.primary)}>
          <Icon size={18} />
        </span>
        {onClick && <ChevronRight size={16} className="text-muted transition group-hover:translate-x-0.5 group-hover:text-primary" />}
      </div>
      <p className="mt-4 font-display text-[26px] font-extrabold leading-none tracking-[-0.03em] text-ink sm:text-[28px]">{value}</p>
      <p className="mt-1.5 text-[13px] font-semibold text-soft">{label}</p>
      {hint && <p className="mt-0.5 text-xs text-muted">{hint}</p>}
    </>
  );
  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="surface-card group p-4 text-left transition duration-150 hover:-translate-y-0.5 hover:shadow-lift sm:p-5"
      >
        {body}
      </button>
    );
  }
  return <div className="surface-card p-4 sm:p-5">{body}</div>;
}

/* ───────────────────────────── Page ───────────────────────────── */

export default function AdminPage() {
  const user = useAppStore((s) => s.user);
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get('tab');
  const tab: AdminTab = ADMIN_TABS.some((t) => t.key === rawTab) ? (rawTab as AdminTab) : 'overview';
  const [refreshTick, setRefreshTick] = useState(0);
  const isStaff = user?.role === 'ADMIN' || user?.role === 'MODERATOR';

  useEffect(() => {
    if (!isStaff) return;
    const onLive = () => setRefreshTick((n) => n + 1);
    window.addEventListener('veyra:admin-refresh', onLive);
    return () => window.removeEventListener('veyra:admin-refresh', onLive);
  }, [isStaff]);

  if (!isStaff) return <AccessDenied />;

  const changeTab = (next: AdminTab) => {
    const nextParams = new URLSearchParams(searchParams);
    if (next === 'overview') nextParams.delete('tab');
    else nextParams.set('tab', next);
    setSearchParams(nextParams, { replace: true });
  };

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:px-8 lg:py-9">
      <header className="relative overflow-hidden rounded-3xl brand-gradient p-6 text-white shadow-lift sm:p-7">
        <div className="pointer-events-none absolute -right-12 -top-20 h-56 w-56 rounded-full bg-white/10 blur-2xl" />
        <div className="pointer-events-none absolute -bottom-24 right-28 h-48 w-48 rounded-full bg-white/10 blur-2xl" />
        <div className="relative flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.14em] text-white/90 backdrop-blur">
              <ShieldCheck size={13} /> {user?.role === 'ADMIN' ? 'Administrator' : 'Moderator'} console
            </span>
            <h1 className="mt-3 font-display text-[28px] font-extrabold tracking-[-0.035em] sm:text-[34px]">Admin dashboard</h1>
            <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-white/80">
              Keep Veyra healthy and welcoming — manage members, review reports and tune platform settings.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1.5 text-xs font-semibold text-white/90 backdrop-blur">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-300 opacity-75" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-300" />
              </span>
              Live updates
            </span>
            <button
              type="button"
              onClick={() => setRefreshTick((n) => n + 1)}
              className="inline-flex items-center gap-2 rounded-xl bg-white/15 px-3.5 py-2 text-sm font-semibold text-white backdrop-blur transition hover:bg-white/25 active:scale-[0.98]"
            >
              <RefreshCw size={15} /> Refresh
            </button>
            <Link
              to="/app/chats"
              className="inline-flex items-center gap-2 rounded-xl bg-white px-3.5 py-2 text-sm font-semibold text-[#2b2470] transition hover:bg-white/90 active:scale-[0.98]"
            >
              <ArrowLeft size={15} /> Back to chats
            </Link>
          </div>
        </div>
      </header>

      <div className="no-scrollbar mt-5 flex max-w-full gap-1 overflow-x-auto rounded-2xl border border-line bg-surface p-1.5 shadow-soft">
        {ADMIN_TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => changeTab(t.key)}
            className={cn(
              'flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-bold transition',
              tab === t.key ? 'bg-primary text-primary-contrast shadow-sm' : 'text-muted hover:bg-surface2 hover:text-ink',
            )}
          >
            <t.icon size={15} /> {t.label}
          </button>
        ))}
      </div>

      <div className="mt-6 animate-fade-up" key={tab}>
        {tab === 'overview' && <OverviewTab refreshTick={refreshTick} onOpenTab={changeTab} />}
        {tab === 'users' && <UsersTab refreshTick={refreshTick} />}
        {tab === 'reports' && <ReportsTab refreshTick={refreshTick} />}
        {tab === 'storage' && <StorageTab refreshTick={refreshTick} />}
        {tab === 'security' && <SecurityTab refreshTick={refreshTick} />}
        {tab === 'settings' && <SettingsTab refreshTick={refreshTick} />}
      </div>
    </div>
  );
}

function AccessDenied() {
  return (
    <div className="mx-auto flex w-full max-w-lg flex-col items-center justify-center px-6 py-24 text-center">
      <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-danger-soft text-danger">
        <Lock size={28} />
      </span>
      <h1 className="mt-5 font-display text-2xl font-extrabold tracking-[-0.03em] text-ink">Staff access only</h1>
      <p className="mt-2 max-w-sm text-sm leading-relaxed text-muted">
        The admin dashboard is available to administrators and moderators. If you believe you should have access, ask a workspace admin to update your role.
      </p>
      <Link to="/app/chats" className="btn-primary mt-6">
        <ArrowLeft size={16} /> Back to chats
      </Link>
    </div>
  );
}

/* ───────────────────────────── Overview ───────────────────────────── */

function OverviewTab({ refreshTick, onOpenTab }: { refreshTick: number; onOpenTab: (tab: AdminTab) => void }) {
  const [data, setData] = useState<OverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const loadedRef = useRef(false);

  const load = useCallback(async () => {
    if (!loadedRef.current) setLoading(true);
    try {
      const res = await api<OverviewData>('/api/admin/stats');
      setData(res);
      setError(null);
      loadedRef.current = true;
    } catch (err) {
      setError(errorMessage(err, 'Could not load platform statistics.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshTick]);

  if (loading && !data) {
    return (
      <div className="space-y-5">
        <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="skeleton h-[132px] w-full !rounded-3xl" />
          ))}
        </div>
        <div className="grid gap-5 xl:grid-cols-3">
          <div className="skeleton h-72 w-full !rounded-3xl xl:col-span-2" />
          <div className="skeleton h-72 w-full !rounded-3xl" />
        </div>
      </div>
    );
  }
  if (error && !data) return <LoadError message={error} onRetry={() => void load()} />;
  if (!data) return null;

  const { stats, health, series } = data;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard
          icon={UsersRound}
          label="Total members"
          value={formatCompact(stats.users.total)}
          hint={`${stats.users.active} active · ${stats.users.online} online now`}
          tone="primary"
        />
        <StatCard
          icon={UserCheck}
          label="New this week"
          value={formatCompact(stats.users.new7d)}
          hint={`${stats.users.verified} email-verified`}
          tone="success"
        />
        <StatCard
          icon={MessageSquareText}
          label="Messages sent"
          value={formatCompact(stats.messages.total)}
          hint={`${formatCompact(stats.messages.today)} today`}
          tone="accent"
        />
        <StatCard
          icon={Inbox}
          label="Conversations"
          value={formatCompact(stats.conversations.total)}
          hint={`${stats.conversations.direct} direct · ${stats.conversations.groups} groups`}
          tone="primary"
        />
        <StatCard
          icon={Phone}
          label="Calls placed"
          value={formatCompact(stats.calls.total)}
          hint={`${formatCompact(stats.calls.today)} today`}
          tone="success"
        />
        <StatCard
          icon={Flag}
          label="Open reports"
          value={formatCompact(stats.reports.open)}
          hint={`${stats.reports.total} all time · review queue`}
          tone={stats.reports.open > 0 ? 'danger' : 'success'}
          onClick={() => onOpenTab('reports')}
        />
        <StatCard
          icon={Clock}
          label="Pending requests"
          value={formatCompact(stats.friendRequests.pending)}
          hint={`${stats.users.suspended} suspended · ${stats.users.deactivated} deactivated`}
          tone="warning"
        />
        <StatCard
          icon={HardDrive}
          label="Files stored"
          value={formatBytes(stats.files.totalBytes)}
          hint={`${stats.files.count.toLocaleString()} files · view storage`}
          tone="primary"
          onClick={() => onOpenTab('storage')}
        />
      </div>

      <div className="grid gap-5 xl:grid-cols-3">
        <section className="surface-card p-5 sm:p-6 xl:col-span-2">
          <ActivityChart series={series} />
        </section>
        <section className="surface-card p-5 sm:p-6">
          <HealthPanel health={health} />
        </section>
      </div>
    </div>
  );
}

function ActivityChart({ series }: { series: SeriesPoint[] }) {
  const max = Math.max(1, ...series.map((p) => Math.max(p.users, p.messages)));
  const totalMessages = series.reduce((sum, p) => sum + p.messages, 0);
  const totalUsers = series.reduce((sum, p) => sum + p.users, 0);
  const ticks = [1, 0.75, 0.5, 0.25, 0];

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-[17px] font-bold tracking-[-0.015em] text-ink">Activity · last 7 days</h2>
          <p className="mt-1 text-sm text-muted">Messages sent and new members joining across the platform.</p>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-semibold text-soft">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-primary" /> Messages <span className="font-medium text-muted">({formatCompact(totalMessages)})</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-accent" /> New members <span className="font-medium text-muted">({formatCompact(totalUsers)})</span>
          </span>
        </div>
      </div>

      <div className="mt-6" role="img" aria-label="Bar chart showing messages and new members per day over the last seven days">
        <div className="relative h-44">
          {ticks.map((t) => (
            <div key={t} className="absolute left-0 right-0 flex items-center" style={{ bottom: `calc(${t * 100}% - 7px)` }}>
              <span className="w-9 shrink-0 pr-2 text-right text-[10px] font-medium tabular-nums text-muted">{Math.round(max * t)}</span>
              <span className="h-px flex-1 bg-line" />
            </div>
          ))}
          <div className="absolute inset-y-0 left-9 right-0 flex items-end justify-between gap-1 sm:gap-3">
            {series.map((p) => {
              const day = new Date(`${p.date}T00:00:00Z`);
              const label = day.toLocaleDateString([], { month: 'short', day: 'numeric', timeZone: 'UTC' });
              const msgPct = p.messages > 0 ? Math.max(5, (p.messages / max) * 100) : 1.5;
              const userPct = p.users > 0 ? Math.max(5, (p.users / max) * 100) : 1.5;
              return (
                <div
                  key={p.date}
                  className="flex h-full min-w-0 flex-1 items-end justify-center gap-1 sm:gap-1.5"
                  title={`${label} — ${p.messages} messages, ${p.users} new members`}
                >
                  <div className="relative flex h-full w-full max-w-[22px] items-end justify-center">
                    {p.messages > 0 && (
                      <span className="absolute hidden text-[10px] font-semibold tabular-nums text-muted sm:block" style={{ bottom: `calc(${msgPct}% + 3px)` }}>
                        {p.messages}
                      </span>
                    )}
                    <div
                      className="w-full rounded-t-md bg-primary transition-all duration-500"
                      style={{ height: `${msgPct}%`, opacity: p.messages > 0 ? 1 : 0.25 }}
                    />
                  </div>
                  <div className="relative flex h-full w-full max-w-[22px] items-end justify-center">
                    {p.users > 0 && (
                      <span className="absolute hidden text-[10px] font-semibold tabular-nums text-muted sm:block" style={{ bottom: `calc(${userPct}% + 3px)` }}>
                        {p.users}
                      </span>
                    )}
                    <div
                      className="w-full rounded-t-md bg-accent transition-all duration-500"
                      style={{ height: `${userPct}%`, opacity: p.users > 0 ? 1 : 0.25 }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
        <div className="mt-2 flex items-start justify-between gap-1 pl-9 sm:gap-3">
          {series.map((p) => {
            const day = new Date(`${p.date}T00:00:00Z`);
            return (
              <div key={p.date} className="min-w-0 flex-1 text-center">
                <p className="truncate text-[11px] font-semibold text-soft">{day.toLocaleDateString([], { weekday: 'short', timeZone: 'UTC' })}</p>
                <p className="truncate text-[10px] text-muted">{day.toLocaleDateString([], { month: 'short', day: 'numeric', timeZone: 'UTC' })}</p>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function HealthPanel({ health }: { health: AdminHealth }) {
  const ok = health.status === 'operational';
  const rows: { label: string; value: string; tone?: 'ok' | 'warn' | 'bad' }[] = [
    { label: 'Database latency', value: `${health.databaseLatencyMs} ms` },
    { label: 'Uptime', value: formatUptime(health.uptimeSeconds) },
    { label: 'Memory (RSS)', value: `${health.memoryUsedMb} MB` },
    { label: 'Socket connections', value: health.socketConnections.toLocaleString() },
    {
      label: 'Storage driver',
      value: `${health.storageDriver}${health.storageHealthy ? '' : ' · unhealthy'}`,
      tone: health.storageHealthy ? 'ok' : 'bad',
    },
    { label: 'Mail delivery', value: health.mailMode },
    { label: 'Web Push', value: health.pushConfigured ? 'Configured' : 'Not configured', tone: health.pushConfigured ? 'ok' : 'warn' },
    { label: 'Redis adapter', value: health.redisConfigured ? 'Configured' : 'In-memory only', tone: health.redisConfigured ? 'ok' : 'warn' },
    {
      label: 'Malware scanning',
      value: health.clamavConfigured ? 'ClamAV enabled' : 'Heuristic checks only',
      tone: health.clamavConfigured ? 'ok' : 'warn',
    },
    { label: 'Runtime', value: `Node ${health.nodeVersion} · ${health.environment}` },
  ];

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
            <Server size={17} />
          </span>
          <div>
            <h2 className="font-display text-[17px] font-bold tracking-[-0.015em] text-ink">System health</h2>
            <p className="mt-0.5 text-sm text-muted">Live service checks.</p>
          </div>
        </div>
        <span className={cn('badge shrink-0', ok ? 'badge-success' : 'badge-danger')}>{ok ? 'Operational' : 'Degraded'}</span>
      </div>
      <dl className="mt-4 flex-1 divide-y divide-line">
        {rows.map((r) => (
          <div key={r.label} className="flex items-center justify-between gap-3 py-2 text-sm">
            <dt className="text-muted">{r.label}</dt>
            <dd
              className={cn(
                'break-anywhere text-right font-semibold',
                r.tone === 'bad' ? 'text-danger' : r.tone === 'warn' ? 'text-warning' : 'text-ink',
              )}
            >
              {r.value}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/* ───────────────────────────── Members ───────────────────────────── */

type AdminAction = 'SUSPEND' | 'DEACTIVATE' | 'ACTIVATE' | 'VERIFY_EMAIL' | 'CHANGE_ROLE' | 'FORCE_LOGOUT';

interface ActionRequest {
  user: AdminUser;
  action: AdminAction;
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  needsReason?: boolean;
  needsRole?: boolean;
}

interface ActionOption {
  action: AdminAction;
  label: string;
  icon: LucideIcon;
  danger?: boolean;
}

function availableActions(actorRole: Role | undefined, actorId: string | undefined, target: AdminUser): ActionOption[] {
  const isSelf = actorId === target.id;
  const isAdmin = actorRole === 'ADMIN';
  const canModerate = isAdmin || (actorRole === 'MODERATOR' && target.role === 'USER');
  const actions: ActionOption[] = [];
  if (canModerate) {
    if (target.status !== 'ACTIVE') actions.push({ action: 'ACTIVATE', label: 'Reactivate account', icon: UserCheck });
    if (target.status !== 'SUSPENDED' && !isSelf) actions.push({ action: 'SUSPEND', label: 'Suspend account', icon: Ban, danger: true });
    if (target.status !== 'DEACTIVATED' && !isSelf) actions.push({ action: 'DEACTIVATE', label: 'Deactivate account', icon: UserX, danger: true });
    if (!target.emailVerified) actions.push({ action: 'VERIFY_EMAIL', label: 'Verify email', icon: BadgeCheck });
    if (!isSelf) actions.push({ action: 'FORCE_LOGOUT', label: 'Sign out everywhere', icon: LogOut });
  }
  if (isAdmin && !isSelf) actions.push({ action: 'CHANGE_ROLE', label: 'Change role…', icon: UserCog });
  return actions;
}

function RoleBadge({ role }: { role: Role }) {
  if (role === 'ADMIN') {
    return (
      <span className="badge-primary">
        <Shield size={10} className="mr-1" /> Admin
      </span>
    );
  }
  if (role === 'MODERATOR') {
    return (
      <span className="badge-warning">
        <ShieldCheck size={10} className="mr-1" /> Mod
      </span>
    );
  }
  return <span className="badge-neutral">Member</span>;
}

function StatusBadge({ status }: { status: AdminUserStatus }) {
  if (status === 'ACTIVE') return <span className="badge-success">Active</span>;
  if (status === 'SUSPENDED') return <span className="badge-warning">Suspended</span>;
  return <span className="badge-danger">Deactivated</span>;
}

function UsersTab({ refreshTick }: { refreshTick: number }) {
  const me = useAppStore((s) => s.user);
  const toast = useAppStore((s) => s.toast);
  const [query, setQuery] = useState('');
  const debouncedQuery = useDebounced(query, 350);
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<UsersResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [request, setRequest] = useState<ActionRequest | null>(null);
  const [reason, setReason] = useState('');
  const [roleDraft, setRoleDraft] = useState<Role>('USER');
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const reqSeq = useRef(0);
  const loadedRef = useRef(false);

  const load = useCallback(async () => {
    const seq = ++reqSeq.current;
    if (!loadedRef.current) setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: '15' });
      const q = debouncedQuery.trim();
      if (q) params.set('q', q);
      if (roleFilter) params.set('role', roleFilter);
      if (statusFilter) params.set('status', statusFilter);
      const res = await api<UsersResponse>(`/api/admin/users?${params.toString()}`);
      if (seq !== reqSeq.current) return;
      setData(res);
      setError(null);
      loadedRef.current = true;
    } catch (err) {
      if (seq === reqSeq.current) setError(errorMessage(err, 'Could not load members.'));
    } finally {
      if (seq === reqSeq.current) setLoading(false);
    }
  }, [page, debouncedQuery, roleFilter, statusFilter]);

  useEffect(() => {
    void load();
  }, [load, refreshTick]);

  useEffect(() => {
    setPage(1);
  }, [debouncedQuery, roleFilter, statusFilter]);

  const execute = async (target: AdminUser, action: AdminAction, extra?: { reason?: string; role?: Role }) => {
    const res = await api<{ user: AdminUser }>(`/api/admin/users/${target.id}`, {
      method: 'PATCH',
      body: { action, ...extra },
    });
    setData((cur) =>
      cur
        ? {
            ...cur,
            users: cur.users.map((u) => (u.id === target.id ? { ...u, ...res.user, storageBytes: u.storageBytes } : u)),
          }
        : cur,
    );
    return res.user;
  };

  const quickAction = async (target: AdminUser, action: 'ACTIVATE' | 'VERIFY_EMAIL') => {
    try {
      await execute(target, action);
      toast(
        action === 'ACTIVATE' ? `@${target.username} can sign in again` : `Email verified for @${target.username}`,
        'success',
      );
    } catch (err) {
      toast(errorMessage(err, 'That action could not be completed.'), 'error');
    }
  };

  const openAction = (target: AdminUser, action: AdminAction) => {
    setActionError(null);
    setReason('');
    setRoleDraft(target.role);
    switch (action) {
      case 'SUSPEND':
        setRequest({
          user: target,
          action,
          title: `Suspend @${target.username}?`,
          message:
            'They will be signed out immediately and won’t be able to sign in until reactivated. Their messages and contacts stay intact.',
          confirmLabel: 'Suspend account',
          danger: true,
          needsReason: true,
        });
        break;
      case 'DEACTIVATE':
        setRequest({
          user: target,
          action,
          title: `Deactivate @${target.username}?`,
          message: 'Their account will be marked as deactivated and every active session will be revoked.',
          confirmLabel: 'Deactivate account',
          danger: true,
          needsReason: true,
        });
        break;
      case 'FORCE_LOGOUT':
        setRequest({
          user: target,
          action,
          title: `Sign out @${target.username} everywhere?`,
          message: 'Every active session for this member will be revoked. They can sign back in right away.',
          confirmLabel: 'Sign out everywhere',
          danger: true,
        });
        break;
      case 'CHANGE_ROLE':
        setRequest({
          user: target,
          action,
          title: `Change role for @${target.username}`,
          message: 'Roles control access to moderation tools and platform settings. This change is recorded as a critical security event.',
          confirmLabel: 'Update role',
          needsRole: true,
        });
        break;
      default:
        break;
    }
  };

  const submitRequest = async () => {
    if (!request) return;
    if (request.needsRole && roleDraft === request.user.role) {
      setActionError('Pick a different role to continue.');
      return;
    }
    setSubmitting(true);
    setActionError(null);
    try {
      const extra: { reason?: string; role?: Role } = {};
      const trimmedReason = reason.trim();
      if (request.needsReason && trimmedReason) extra.reason = trimmedReason;
      if (request.needsRole) extra.role = roleDraft;
      const updated = await execute(request.user, request.action, extra);
      const messages: Record<AdminAction, string> = {
        SUSPEND: `@${request.user.username} has been suspended`,
        DEACTIVATE: `@${request.user.username} has been deactivated`,
        ACTIVATE: `@${request.user.username} is active again`,
        VERIFY_EMAIL: `Email verified for @${request.user.username}`,
        CHANGE_ROLE: `@${request.user.username} is now ${ROLE_LABEL[updated.role]}`,
        FORCE_LOGOUT: `Signed out @${request.user.username} everywhere`,
      };
      toast(messages[request.action], 'success');
      setRequest(null);
    } catch (err) {
      setActionError(errorMessage(err, 'That action could not be completed.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <section className="surface-card p-4 sm:p-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="relative min-w-0 flex-1">
            <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by name, username or email…"
              className="input pl-10"
              aria-label="Search members"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className="input w-auto min-w-[132px] cursor-pointer"
              aria-label="Filter by role"
            >
              <option value="">All roles</option>
              <option value="USER">Members</option>
              <option value="MODERATOR">Moderators</option>
              <option value="ADMIN">Administrators</option>
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="input w-auto min-w-[140px] cursor-pointer"
              aria-label="Filter by status"
            >
              <option value="">All statuses</option>
              <option value="ACTIVE">Active</option>
              <option value="SUSPENDED">Suspended</option>
              <option value="DEACTIVATED">Deactivated</option>
            </select>
          </div>
        </div>
      </section>

      {error && !data ? (
        <LoadError message={error} onRetry={() => void load()} />
      ) : loading && !data ? (
        <ListSkeleton rows={6} />
      ) : data ? (
        data.users.length === 0 ? (
          <div className="surface-card">
            <EmptyState
              icon={<UsersRound size={26} />}
              title="No members found"
              description="Try a different search term or clear the role and status filters."
              action={
                query || roleFilter || statusFilter ? (
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    onClick={() => {
                      setQuery('');
                      setRoleFilter('');
                      setStatusFilter('');
                    }}
                  >
                    Clear filters
                  </button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <section className="surface-card overflow-hidden">
            <div className="scroll-thin overflow-x-auto">
              <table className="w-full min-w-[860px] text-left text-sm">
                <thead>
                  <tr className="border-b border-line bg-surface2/60 text-[11px] font-bold uppercase tracking-[0.1em] text-muted">
                    <th className="px-5 py-3">Member</th>
                    <th className="px-3 py-3">Role</th>
                    <th className="px-3 py-3">Status</th>
                    <th className="hidden px-3 py-3 xl:table-cell">Activity</th>
                    <th className="hidden px-3 py-3 lg:table-cell">Joined</th>
                    <th className="hidden px-3 py-3 xl:table-cell">Last seen</th>
                    <th className="px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {data.users.map((u) => (
                    <UserRow key={u.id} user={u} me={me} onAction={openAction} onQuick={quickAction} />
                  ))}
                </tbody>
              </table>
            </div>
            <div className="border-t border-line px-5 pb-4">
              <Pagination page={data.page} totalPages={data.totalPages} total={data.total} noun="members" onPage={setPage} />
            </div>
          </section>
        )
      ) : null}

      <Modal
        open={Boolean(request)}
        onClose={() => {
          if (!submitting) setRequest(null);
        }}
        title={request?.title}
        subtitle={request?.user ? `${request.user.name} · ${request.user.email}` : undefined}
        size="md"
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={() => setRequest(null)} disabled={submitting}>
              Cancel
            </button>
            <button
              type="button"
              className={request?.danger ? 'btn-danger' : 'btn-primary'}
              onClick={() => void submitRequest()}
              disabled={submitting || Boolean(request?.needsRole && request.user.role === roleDraft)}
            >
              {submitting && <Spinner size={15} />}
              {request?.confirmLabel || 'Confirm'}
            </button>
          </>
        }
      >
        {request && (
          <div className="space-y-4">
            <p className="text-sm leading-relaxed text-soft">{request.message}</p>

            {request.needsRole && (
              <div>
                <p className="label">New role</p>
                <div className="space-y-2">
                  {ROLE_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setRoleDraft(opt.value)}
                      disabled={submitting}
                      className={cn(
                        'flex w-full items-start gap-3 rounded-xl border px-3.5 py-3 text-left transition',
                        roleDraft === opt.value
                          ? 'border-primary bg-primary-soft/60 ring-4 ring-[var(--ring)]'
                          : 'border-line bg-surface hover:bg-surface2',
                      )}
                    >
                      <span
                        className={cn(
                          'mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2',
                          roleDraft === opt.value ? 'border-primary' : 'border-line-strong',
                        )}
                      >
                        {roleDraft === opt.value && <span className="h-2 w-2 rounded-full bg-primary" />}
                      </span>
                      <span className="min-w-0">
                        <span className="flex items-center gap-2 text-sm font-semibold text-ink">
                          {opt.label}
                          {opt.value === request.user.role && <span className="badge-neutral">Current</span>}
                        </span>
                        <span className="mt-0.5 block text-xs leading-relaxed text-muted">{opt.description}</span>
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {request.needsReason && (
              <div>
                <label className="label" htmlFor="admin-action-reason">
                  Reason <span className="font-normal normal-case tracking-normal text-muted">(optional, kept internal)</span>
                </label>
                <textarea
                  id="admin-action-reason"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  rows={3}
                  maxLength={300}
                  disabled={submitting}
                  placeholder="Add context for the audit log…"
                  className="input resize-none"
                />
                <p className="mt-1 text-right text-[11px] text-muted">{reason.length}/300</p>
              </div>
            )}

            {actionError && (
              <div className="flex items-start gap-2 rounded-xl border border-danger/30 bg-danger-soft px-3.5 py-3 text-sm font-medium text-danger">
                <AlertTriangle size={16} className="mt-0.5 shrink-0" />
                <span>{actionError}</span>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}

function UserRow({
  user,
  me,
  onAction,
  onQuick,
}: {
  user: AdminUser;
  me: User | null;
  onAction: (user: AdminUser, action: AdminAction) => void;
  onQuick: (user: AdminUser, action: 'ACTIVATE' | 'VERIFY_EMAIL') => void;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const actions = availableActions(me?.role, me?.id, user);

  return (
    <tr className="transition-colors hover:bg-surface2/50">
      <td className="px-5 py-3">
        <div className="flex items-center gap-3">
          <Avatar name={user.name} src={user.avatarUrl} size={38} seed={user.username} showStatus online={user.online} />
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 font-semibold text-ink">
              <span className="truncate">{user.name}</span>
              {user.emailVerified && <BadgeCheck size={14} className="shrink-0 text-primary" aria-label="Email verified" />}
              {me?.id === user.id && <span className="badge-primary shrink-0">You</span>}
            </p>
            <p className="truncate text-xs text-muted">
              @{user.username} · {user.email}
            </p>
          </div>
        </div>
      </td>
      <td className="px-3 py-3">
        <RoleBadge role={user.role} />
      </td>
      <td className="px-3 py-3">
        <StatusBadge status={user.status} />
      </td>
      <td className="hidden px-3 py-3 xl:table-cell">
        <p className="text-xs text-soft">
          <span className="font-semibold text-ink">{formatCompact(user.messageCount)}</span> messages
        </p>
        <p className="text-xs text-muted">
          {user.fileCount} files · {formatBytes(user.storageBytes)}
        </p>
      </td>
      <td className="hidden px-3 py-3 text-xs text-muted lg:table-cell">{formatDateShort(user.createdAt)}</td>
      <td className="hidden px-3 py-3 text-xs text-muted xl:table-cell">
        {user.online ? (
          <span className="font-semibold text-success">Online</span>
        ) : user.lastSeenAt ? (
          formatListTime(user.lastSeenAt)
        ) : (
          '—'
        )}
      </td>
      <td className="px-5 py-3 text-right">
        {actions.length === 0 ? (
          <span className="text-xs text-muted">—</span>
        ) : (
          <>
            <button
              type="button"
              className="icon-btn-sm"
              onClick={(e) => setAnchor(anchor ? null : e.currentTarget)}
              aria-label={`Actions for ${user.name}`}
              aria-haspopup="menu"
            >
              <MoreHorizontal size={17} />
            </button>
            <Popover anchor={anchor} onClose={() => setAnchor(null)} width={230} align="end" ariaLabel={`Actions for ${user.name}`}>
              {actions.map((a) => (
                <button
                  key={a.action}
                  type="button"
                  className={cn('menu-item', a.danger && 'text-danger hover:bg-danger-soft hover:text-danger')}
                  onClick={() => {
                    setAnchor(null);
                    if (a.action === 'ACTIVATE' || a.action === 'VERIFY_EMAIL') onQuick(user, a.action);
                    else onAction(user, a.action);
                  }}
                >
                  <a.icon size={15} /> {a.label}
                </button>
              ))}
            </Popover>
          </>
        )}
      </td>
    </tr>
  );
}

/* ───────────────────────────── Reports ───────────────────────────── */

type ReportFilter = '' | 'OPEN' | 'RESOLVED' | 'DISMISSED';

const REPORT_FILTERS: { key: ReportFilter; label: string }[] = [
  { key: 'OPEN', label: 'Open' },
  { key: '', label: 'All' },
  { key: 'RESOLVED', label: 'Resolved' },
  { key: 'DISMISSED', label: 'Dismissed' },
];

function ReportsTab({ refreshTick }: { refreshTick: number }) {
  const toast = useAppStore((s) => s.toast);
  const [statusFilter, setStatusFilter] = useState<ReportFilter>('OPEN');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<ReportsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [review, setReview] = useState<{ report: AdminReport; status: 'RESOLVED' | 'DISMISSED' } | null>(null);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const reqSeq = useRef(0);
  const loadedRef = useRef(false);

  const load = useCallback(async () => {
    const seq = ++reqSeq.current;
    if (!loadedRef.current) setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: '15' });
      if (statusFilter) params.set('status', statusFilter);
      const res = await api<ReportsResponse>(`/api/admin/reports?${params.toString()}`);
      if (seq !== reqSeq.current) return;
      setData(res);
      setError(null);
      loadedRef.current = true;
    } catch (err) {
      if (seq === reqSeq.current) setError(errorMessage(err, 'Could not load reports.'));
    } finally {
      if (seq === reqSeq.current) setLoading(false);
    }
  }, [page, statusFilter]);

  useEffect(() => {
    void load();
  }, [load, refreshTick]);

  const changeFilter = (next: ReportFilter) => {
    setStatusFilter(next);
    setPage(1);
  };

  const openReview = (report: AdminReport, status: 'RESOLVED' | 'DISMISSED') => {
    setNote('');
    setReviewError(null);
    setReview({ report, status });
  };

  const submitReview = async () => {
    if (!review) return;
    setSubmitting(true);
    setReviewError(null);
    try {
      const body: { status: string; resolutionNote?: string } = { status: review.status };
      if (note.trim()) body.resolutionNote = note.trim();
      await api(`/api/admin/reports/${review.report.id}`, { method: 'PATCH', body });
      toast(
        review.status === 'RESOLVED'
          ? 'Report resolved — the reporter has been notified'
          : 'Report dismissed — the reporter has been notified',
        'success',
      );
      setReview(null);
      await load();
    } catch (err) {
      setReviewError(errorMessage(err, 'Could not update that report.'));
    } finally {
      setSubmitting(false);
    }
  };

  const reopen = async (report: AdminReport) => {
    setBusyId(report.id);
    try {
      await api(`/api/admin/reports/${report.id}`, { method: 'PATCH', body: { status: 'OPEN' } });
      toast('Report reopened', 'success');
      await load();
    } catch (err) {
      toast(errorMessage(err, 'Could not reopen that report.'), 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap gap-1 rounded-2xl border border-line bg-surface p-1 shadow-soft">
          {REPORT_FILTERS.map((f) => (
            <button
              key={f.key || 'all'}
              type="button"
              onClick={() => changeFilter(f.key)}
              className={cn(
                'rounded-xl px-3.5 py-1.5 text-sm font-bold transition',
                statusFilter === f.key ? 'bg-primary text-primary-contrast shadow-sm' : 'text-muted hover:bg-surface2 hover:text-ink',
              )}
            >
              {f.label}
            </button>
          ))}
        </div>
        {data && <p className="text-xs font-medium text-muted">{data.total.toLocaleString()} {data.total === 1 ? 'report' : 'reports'}</p>}
      </div>

      {error && !data ? (
        <LoadError message={error} onRetry={() => void load()} />
      ) : loading && !data ? (
        <ListSkeleton rows={4} />
      ) : data ? (
        data.reports.length === 0 ? (
          <div className="surface-card">
            <EmptyState
              icon={<Flag size={26} />}
              title={statusFilter === 'OPEN' ? 'The queue is clear' : 'Nothing to show here'}
              description={
                statusFilter === 'OPEN'
                  ? 'There are no open reports right now. New reports from members will appear here automatically.'
                  : 'No reports match this filter yet.'
              }
            />
          </div>
        ) : (
          <>
            <div className="space-y-3.5">
              {data.reports.map((report) => (
                <ReportCard
                  key={report.id}
                  report={report}
                  busy={busyId === report.id}
                  onResolve={() => openReview(report, 'RESOLVED')}
                  onDismiss={() => openReview(report, 'DISMISSED')}
                  onReopen={() => void reopen(report)}
                />
              ))}
            </div>
            <Pagination page={data.page} totalPages={data.totalPages} total={data.total} noun="reports" onPage={setPage} />
          </>
        )
      ) : null}

      <Modal
        open={Boolean(review)}
        onClose={() => {
          if (!submitting) setReview(null);
        }}
        title={review?.status === 'RESOLVED' ? 'Resolve report' : 'Dismiss report'}
        subtitle={review ? `${review.report.reason} · reported by @${review.report.reporter.username}` : undefined}
        size="md"
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={() => setReview(null)} disabled={submitting}>
              Cancel
            </button>
            <button
              type="button"
              className={review?.status === 'RESOLVED' ? 'btn-primary' : 'btn-secondary'}
              onClick={() => void submitReview()}
              disabled={submitting}
            >
              {submitting && <Spinner size={15} />}
              {review?.status === 'RESOLVED' ? 'Resolve report' : 'Dismiss report'}
            </button>
          </>
        }
      >
        {review && (
          <div className="space-y-4">
            <p className="text-sm leading-relaxed text-soft">
              {review.status === 'RESOLVED'
                ? 'Resolving closes this report and tells the reporter that action was taken. Use the note to explain what happened.'
                : 'Dismissing closes this report and tells the reporter that no action was needed after review.'}
            </p>
            <div>
              <label className="label" htmlFor="report-note">
                Note to the reporter <span className="font-normal normal-case tracking-normal text-muted">(optional)</span>
              </label>
              <textarea
                id="report-note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                rows={3}
                maxLength={600}
                disabled={submitting}
                placeholder={review.status === 'RESOLVED' ? 'e.g. Thanks — we reviewed the message and took action.' : 'e.g. We reviewed this and it doesn’t break our rules.'}
                className="input resize-none"
              />
              <p className="mt-1 text-right text-[11px] text-muted">{note.length}/600</p>
            </div>
            {reviewError && (
              <div className="flex items-start gap-2 rounded-xl border border-danger/30 bg-danger-soft px-3.5 py-3 text-sm font-medium text-danger">
                <AlertTriangle size={16} className="mt-0.5 shrink-0" />
                <span>{reviewError}</span>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}

function ReportCard({
  report,
  busy,
  onResolve,
  onDismiss,
  onReopen,
}: {
  report: AdminReport;
  busy: boolean;
  onResolve: () => void;
  onDismiss: () => void;
  onReopen: () => void;
}) {
  const statusMeta =
    report.status === 'OPEN'
      ? { label: 'Open', cls: 'badge-warning' }
      : report.status === 'RESOLVED'
        ? { label: 'Resolved', cls: 'badge-success' }
        : { label: 'Dismissed', cls: 'badge-neutral' };

  return (
    <article className="surface-card p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span
            className={cn(
              'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl',
              report.targetType === 'MESSAGE' ? 'bg-danger-soft text-danger' : 'bg-warning-soft text-warning',
            )}
          >
            {report.targetType === 'MESSAGE' ? <MessageSquareText size={18} /> : <Flag size={18} />}
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-display text-[15px] font-bold text-ink">{report.reason}</h3>
              <span className="badge-neutral">{report.targetType === 'MESSAGE' ? 'Message' : 'Member'}</span>
              <span className={cn('badge', statusMeta.cls)}>{statusMeta.label}</span>
            </div>
            <p className="mt-1 text-xs text-muted">Reported {formatFullDate(report.createdAt)}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {report.status === 'OPEN' ? (
            <>
              <button type="button" className="btn-secondary btn-sm" onClick={onDismiss}>
                <XCircle size={14} /> Dismiss
              </button>
              <button type="button" className="btn-primary btn-sm" onClick={onResolve}>
                <CheckCircle2 size={14} /> Resolve
              </button>
            </>
          ) : (
            <button type="button" className="btn-ghost btn-sm" disabled={busy} onClick={onReopen}>
              {busy ? <Spinner size={13} /> : <RotateCcw size={14} />} Reopen
            </button>
          )}
        </div>
      </div>

      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        <div className="flex min-w-0 items-center gap-2 rounded-xl bg-surface2/70 px-3 py-2">
          <span className="shrink-0 text-[10px] font-bold uppercase tracking-[0.12em] text-muted">Reporter</span>
          <Avatar name={report.reporter.name} src={report.reporter.avatarUrl} size={24} seed={report.reporter.username} />
          <span className="truncate text-sm font-semibold text-ink">{report.reporter.name}</span>
          <span className="truncate text-xs text-muted">@{report.reporter.username}</span>
        </div>
        <div className="flex min-w-0 items-center gap-2 rounded-xl bg-surface2/70 px-3 py-2">
          <span className="shrink-0 text-[10px] font-bold uppercase tracking-[0.12em] text-muted">Target</span>
          {report.targetUser ? (
            <>
              <Avatar name={report.targetUser.name} src={report.targetUser.avatarUrl} size={24} seed={report.targetUser.username} />
              <span className="truncate text-sm font-semibold text-ink">{report.targetUser.name}</span>
              <span className="truncate text-xs text-muted">@{report.targetUser.username}</span>
            </>
          ) : (
            <span className="text-sm text-muted">—</span>
          )}
        </div>
      </div>

      {report.details && (
        <div className="mt-3 rounded-xl border border-line bg-surface2/50 px-3.5 py-3">
          <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">Details from reporter</p>
          <p className="mt-1 whitespace-pre-wrap break-anywhere text-sm leading-relaxed text-soft">{report.details}</p>
        </div>
      )}

      {report.message && (
        <div className="mt-3 rounded-xl border border-line bg-surface2/50 px-3.5 py-3">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
            <span className="font-semibold text-soft">{report.message.sender.name}</span>
            <span>in {report.message.conversationName}</span>
            <span>·</span>
            <span>{formatFullDate(report.message.createdAt)}</span>
          </div>
          <p
            className={cn(
              'mt-1.5 whitespace-pre-wrap break-anywhere text-sm leading-relaxed',
              report.message.deletedAt || !report.message.content ? 'italic text-muted' : 'text-ink',
            )}
          >
            {report.message.deletedAt
              ? 'This message was deleted by its sender.'
              : report.message.content || 'This message has no text content (attachment only).'}
          </p>
        </div>
      )}

      {report.status !== 'OPEN' && (
        <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-line pt-3 text-xs text-muted">
          <span className="font-semibold text-soft">
            {report.status === 'RESOLVED' ? 'Resolved' : 'Dismissed'}
            {report.reviewer ? ` by ${report.reviewer.name}` : ''}
          </span>
          {report.reviewedAt && <span>· {formatFullDate(report.reviewedAt)}</span>}
          {report.resolutionNote && <span className="w-full text-soft sm:w-auto">“{report.resolutionNote}”</span>}
        </div>
      )}
    </article>
  );
}

/* ───────────────────────────── Storage ───────────────────────────── */

function StorageTab({ refreshTick }: { refreshTick: number }) {
  const [data, setData] = useState<StorageResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const loadedRef = useRef(false);

  const load = useCallback(async () => {
    if (!loadedRef.current) setLoading(true);
    try {
      const res = await api<StorageResponse>('/api/admin/storage');
      setData(res);
      setError(null);
      loadedRef.current = true;
    } catch (err) {
      setError(errorMessage(err, 'Could not load storage usage.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshTick]);

  if (loading && !data) return <ListSkeleton rows={5} />;
  if (error && !data) return <LoadError message={error} onRetry={() => void load()} />;
  if (!data) return null;

  const totalBytes = Math.max(1, data.total.bytes);
  const topUploader = data.topOwners[0];
  const largestPurpose = [...data.byPurpose].sort((a, b) => b.bytes - a.bytes)[0];

  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-3 sm:gap-4">
        <StatCard icon={HardDrive} label="Total stored" value={formatBytes(data.total.bytes)} hint={`${data.total.count.toLocaleString()} files across Veyra`} tone="primary" />
        <StatCard
          icon={FileText}
          label="Largest category"
          value={largestPurpose ? formatBytes(largestPurpose.bytes) : '0 B'}
          hint={largestPurpose ? `${purposeLabel(largestPurpose.purpose)} · ${largestPurpose.count} files` : 'No uploads yet'}
          tone="accent"
        />
        <StatCard
          icon={UsersRound}
          label="Top uploader"
          value={topUploader ? topUploader.owner.name : '—'}
          hint={topUploader ? `${formatBytes(topUploader.bytes)} · ${topUploader.count} files` : 'No uploads yet'}
          tone="success"
        />
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="surface-card p-5 sm:p-6">
          <h2 className="font-display text-[17px] font-bold tracking-[-0.015em] text-ink">Usage by category</h2>
          <p className="mt-1 text-sm text-muted">How uploaded files are distributed.</p>
          {data.byPurpose.length === 0 ? (
            <p className="mt-6 text-sm text-muted">Nothing has been uploaded yet.</p>
          ) : (
            <div className="mt-5 space-y-4">
              {data.byPurpose
                .slice()
                .sort((a, b) => b.bytes - a.bytes)
                .map((p) => (
                  <div key={p.purpose}>
                    <div className="flex items-baseline justify-between gap-3 text-sm">
                      <span className="font-semibold text-ink">{purposeLabel(p.purpose)}</span>
                      <span className="text-xs text-muted">
                        {formatBytes(p.bytes)} · {p.count} {p.count === 1 ? 'file' : 'files'}
                      </span>
                    </div>
                    <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-surface3">
                      <div className="h-full rounded-full bg-primary transition-all duration-500" style={{ width: `${Math.max(2, (p.bytes / totalBytes) * 100)}%` }} />
                    </div>
                  </div>
                ))}
            </div>
          )}
        </section>

        <section className="surface-card p-5 sm:p-6">
          <h2 className="font-display text-[17px] font-bold tracking-[-0.015em] text-ink">Top storage owners</h2>
          <p className="mt-1 text-sm text-muted">Members using the most space.</p>
          {data.topOwners.length === 0 ? (
            <p className="mt-6 text-sm text-muted">No uploads yet.</p>
          ) : (
            <div className="mt-4 space-y-3.5">
              {data.topOwners.map((row) => (
                <div key={row.owner.id} className="flex items-center gap-3">
                  <Avatar name={row.owner.name} size={34} seed={row.owner.username} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-3">
                      <p className="truncate text-sm font-semibold text-ink">
                        {row.owner.name} <span className="font-normal text-muted">@{row.owner.username}</span>
                      </p>
                      <span className="shrink-0 text-xs text-muted">{formatBytes(row.bytes)}</span>
                    </div>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface3">
                      <div className="h-full rounded-full bg-accent transition-all duration-500" style={{ width: `${Math.max(2, (row.bytes / totalBytes) * 100)}%` }} />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <section className="surface-card overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-5 pb-3 pt-5 sm:px-6">
          <div>
            <h2 className="font-display text-[17px] font-bold tracking-[-0.015em] text-ink">Recent uploads</h2>
            <p className="mt-1 text-sm text-muted">The newest files stored on the platform.</p>
          </div>
        </div>
        {data.recentFiles.length === 0 ? (
          <p className="px-5 pb-6 text-sm text-muted sm:px-6">No files have been uploaded yet.</p>
        ) : (
          <div className="divide-y divide-line border-t border-line">
            {data.recentFiles.map((f) => (
              <div key={f.id} className="flex flex-wrap items-center gap-3 px-5 py-3 sm:px-6">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
                  <FileText size={16} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-ink">{f.name}</p>
                  <p className="truncate text-xs text-muted">
                    {f.owner.name} (@{f.owner.username}) · {formatFullDate(f.createdAt)}
                  </p>
                </div>
                <span className="badge-neutral shrink-0">{purposeLabel(f.purpose)}</span>
                <span className="w-16 shrink-0 text-right text-xs font-semibold tabular-nums text-soft">{formatBytes(f.size)}</span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

/* ───────────────────────────── Security log ───────────────────────────── */

function SecurityTab({ refreshTick }: { refreshTick: number }) {
  const [severity, setSeverity] = useState('');
  const [type, setType] = useState('');
  const debouncedType = useDebounced(type, 350);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<SecurityEventsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const reqSeq = useRef(0);
  const loadedRef = useRef(false);

  const load = useCallback(async () => {
    const seq = ++reqSeq.current;
    if (!loadedRef.current) setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: '25' });
      if (severity) params.set('severity', severity);
      if (debouncedType.trim()) params.set('type', debouncedType.trim());
      const res = await api<SecurityEventsResponse>(`/api/admin/security-events?${params.toString()}`);
      if (seq !== reqSeq.current) return;
      setData(res);
      setError(null);
      loadedRef.current = true;
    } catch (err) {
      if (seq === reqSeq.current) setError(errorMessage(err, 'Could not load security events.'));
    } finally {
      if (seq === reqSeq.current) setLoading(false);
    }
  }, [page, severity, debouncedType]);

  useEffect(() => {
    void load();
  }, [load, refreshTick]);

  useEffect(() => {
    setPage(1);
  }, [severity, debouncedType]);

  return (
    <div className="space-y-4">
      <section className="surface-card p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative min-w-0 flex-1">
            <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
            <input
              value={type}
              onChange={(e) => setType(e.target.value)}
              placeholder="Filter by event type, e.g. LOGIN_FAILED…"
              className="input pl-10"
              aria-label="Filter by event type"
            />
          </div>
          <select value={severity} onChange={(e) => setSeverity(e.target.value)} className="input w-auto min-w-[150px] cursor-pointer" aria-label="Filter by severity">
            <option value="">All severities</option>
            <option value="INFO">Info</option>
            <option value="WARNING">Warning</option>
            <option value="CRITICAL">Critical</option>
          </select>
        </div>
        <p className="mt-3 flex items-start gap-2 text-xs leading-relaxed text-muted">
          <Info size={14} className="mt-0.5 shrink-0" />
          Sign-ins, password changes, moderation actions and platform setting changes are recorded here automatically.
        </p>
      </section>

      {error && !data ? (
        <LoadError message={error} onRetry={() => void load()} />
      ) : loading && !data ? (
        <ListSkeleton rows={7} />
      ) : data ? (
        data.events.length === 0 ? (
          <div className="surface-card">
            <EmptyState icon={<ShieldAlert size={26} />} title="No security events" description="Nothing matches these filters yet. Events will show up here as they happen." />
          </div>
        ) : (
          <section className="surface-card overflow-hidden">
            <div className="divide-y divide-line">
              {data.events.map((event) => (
                <SecurityEventRow key={event.id} event={event} />
              ))}
            </div>
            <div className="border-t border-line px-5 pb-4">
              <Pagination page={data.page} totalPages={data.totalPages} total={data.total} noun="events" onPage={setPage} />
            </div>
          </section>
        )
      ) : null}
    </div>
  );
}

function SecurityEventRow({ event }: { event: SecurityEventItem }) {
  const sev =
    event.severity === 'CRITICAL'
      ? { cls: 'badge-danger', icon: ShieldAlert, iconCls: 'bg-danger-soft text-danger' }
      : event.severity === 'WARNING'
        ? { cls: 'badge-warning', icon: AlertTriangle, iconCls: 'bg-warning-soft text-warning' }
        : { cls: 'badge-primary', icon: Info, iconCls: 'bg-primary-soft text-primary' };
  const Icon = sev.icon;
  let metaText: string | null = null;
  if (event.metadata && typeof event.metadata === 'object') {
    const keys = Object.keys(event.metadata as Record<string, unknown>);
    if (keys.length > 0) {
      try {
        metaText = JSON.stringify(event.metadata);
      } catch {
        metaText = null;
      }
    }
  }

  return (
    <div className="flex items-start gap-3 px-4 py-3.5 sm:px-5">
      <span className={cn('mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl', sev.iconCls)}>
        <Icon size={16} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <p className="text-sm font-semibold text-ink">{formatEventType(event.type)}</p>
          <span className={cn('badge', sev.cls)}>{event.severity}</span>
          <span className="text-xs text-muted">{formatFullDate(event.createdAt)}</span>
        </div>
        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted">
          {event.user && (
            <span>
              Member: <span className="font-medium text-soft">{event.user.name}</span> @{event.user.username}
            </span>
          )}
          {event.actor && (
            <span>
              By: <span className="font-medium text-soft">{event.actor.name}</span> @{event.actor.username}
            </span>
          )}
          {event.ipAddress && <span className="tabular-nums">IP {event.ipAddress}</span>}
        </div>
        {event.userAgent && <p className="mt-0.5 truncate text-[11px] text-muted" title={event.userAgent}>{event.userAgent}</p>}
        {metaText && (
          <code className="mt-1.5 block break-anywhere rounded-lg bg-surface2 px-2.5 py-1.5 font-mono text-[11px] leading-relaxed text-soft" title={metaText}>
            {metaText}
          </code>
        )}
      </div>
    </div>
  );
}

/* ───────────────────────────── Platform settings ───────────────────────────── */

function SettingsTab({ refreshTick }: { refreshTick: number }) {
  const user = useAppStore((s) => s.user);
  const toast = useAppStore((s) => s.toast);
  const isAdmin = user?.role === 'ADMIN';
  const [settings, setSettings] = useState<PlatformSettings | null>(null);
  const [draft, setDraft] = useState<PlatformSettings | null>(null);
  const [cap, setCap] = useState(25);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const loadedRef = useRef(false);

  const load = useCallback(async () => {
    if (!loadedRef.current) setLoading(true);
    try {
      const res = await api<{ settings: PlatformSettings; maxUploadMbCap: number }>('/api/admin/settings');
      setSettings(res.settings);
      setDraft(res.settings);
      setCap(res.maxUploadMbCap);
      setError(null);
      loadedRef.current = true;
    } catch (err) {
      setError(errorMessage(err, 'Could not load platform settings.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshTick]);

  const dirty = useMemo(() => {
    if (!settings || !draft) return false;
    return (Object.keys(settings) as (keyof PlatformSettings)[]).some((k) => settings[k] !== draft[k]);
  }, [settings, draft]);

  const patchDraft = <K extends keyof PlatformSettings>(key: K, value: PlatformSettings[K]) => {
    setDraft((d) => (d ? { ...d, [key]: value } : d));
    setFormError(null);
  };

  const save = async () => {
    if (!settings || !draft || !isAdmin || !dirty) return;
    const patch: Partial<PlatformSettings> = {};
    (Object.keys(draft) as (keyof PlatformSettings)[]).forEach((key) => {
      if (draft[key] !== settings[key]) {
        (patch as Record<string, unknown>)[key] = draft[key];
      }
    });
    if (patch.maintenanceMessage !== undefined) {
      const trimmed = draft.maintenanceMessage.trim();
      if (trimmed.length < 5 || trimmed.length > 300) {
        setFormError('The maintenance message must be between 5 and 300 characters.');
        return;
      }
      patch.maintenanceMessage = trimmed;
    }
    if (patch.maxUploadMb !== undefined) {
      const clamped = Math.max(1, Math.min(cap, Math.round(patch.maxUploadMb)));
      if (!Number.isFinite(clamped)) {
        setFormError('Enter a valid upload limit in megabytes.');
        return;
      }
      patch.maxUploadMb = clamped;
    }
    setSaving(true);
    setFormError(null);
    try {
      const res = await api<{ settings: PlatformSettings }>('/api/admin/settings', { method: 'PATCH', body: patch });
      setSettings(res.settings);
      setDraft(res.settings);
      toast('Platform settings saved', 'success');
    } catch (err) {
      setFormError(errorMessage(err, 'Could not save platform settings.'));
    } finally {
      setSaving(false);
    }
  };

  if (loading && !draft) return <ListSkeleton rows={5} />;
  if (error && !draft) return <LoadError message={error} onRetry={() => void load()} />;
  if (!draft) return null;

  return (
    <div className="space-y-5">
      {!isAdmin && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-primary/25 bg-primary-soft px-4 py-3 text-sm font-medium text-primary">
          <Lock size={16} className="mt-0.5 shrink-0" />
          <span>You have read-only access. Only administrators can change platform settings.</span>
        </div>
      )}

      <section className="surface-card p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
            <ShieldCheck size={17} />
          </span>
          <div>
            <h2 className="font-display text-[17px] font-bold tracking-[-0.015em] text-ink">Access & availability</h2>
            <p className="mt-1 text-sm leading-relaxed text-muted">Control who can join and whether the app is open for everyone.</p>
          </div>
        </div>

        <div className="mt-5 divide-y divide-line">
          <div className="flex items-start justify-between gap-4 py-4 first:pt-0">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-ink">Open registration</p>
              <p className="mt-1 text-sm leading-relaxed text-muted">Allow new people to create accounts. Existing members can always sign in.</p>
            </div>
            <Toggle checked={draft.registrationEnabled} onChange={(v) => patchDraft('registrationEnabled', v)} disabled={!isAdmin || saving} label="Open registration" />
          </div>

          <div className="flex items-start justify-between gap-4 py-4">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-ink">Maintenance mode</p>
              <p className="mt-1 text-sm leading-relaxed text-muted">Temporarily pause Veyra for members. Staff keep full access so you can keep working.</p>
            </div>
            <Toggle checked={draft.maintenanceMode} onChange={(v) => patchDraft('maintenanceMode', v)} disabled={!isAdmin || saving} label="Maintenance mode" />
          </div>

          {draft.maintenanceMode && (
            <div className="flex items-start gap-2.5 rounded-xl border border-warning/30 bg-warning-soft px-3.5 py-3 text-sm font-medium text-warning">
              <AlertTriangle size={16} className="mt-0.5 shrink-0" />
              <span>Maintenance mode is on. Members will see your message below and won’t be able to use the app until you turn it off.</span>
            </div>
          )}

          <div className="py-4">
            <label className="label" htmlFor="maintenance-message">
              Maintenance message
            </label>
            <textarea
              id="maintenance-message"
              value={draft.maintenanceMessage}
              onChange={(e) => patchDraft('maintenanceMessage', e.target.value)}
              rows={2}
              maxLength={300}
              disabled={!isAdmin || saving}
              className="input resize-none"
              placeholder="Tell members why Veyra is briefly unavailable…"
            />
            <div className="mt-1 flex items-center justify-between gap-3 text-[11px] text-muted">
              <span>Shown on the maintenance screen. 5–300 characters.</span>
              <span className="tabular-nums">{draft.maintenanceMessage.length}/300</span>
            </div>
          </div>
        </div>
      </section>

      <section className="surface-card p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
            <Settings2 size={17} />
          </span>
          <div>
            <h2 className="font-display text-[17px] font-bold tracking-[-0.015em] text-ink">Sharing & uploads</h2>
            <p className="mt-1 text-sm leading-relaxed text-muted">Set limits for files and control which collaboration features members can use.</p>
          </div>
        </div>

        <div className="mt-5 divide-y divide-line">
          <div className="py-4 first:pt-0">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <label className="text-sm font-semibold text-ink" htmlFor="max-upload-mb">
                  Maximum upload size
                </label>
                <p className="mt-1 text-sm leading-relaxed text-muted">
                  Per-file limit for attachments. Server cap is {cap} MB; changes apply to new uploads right away.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <input
                  id="max-upload-mb"
                  type="number"
                  min={1}
                  max={cap}
                  value={draft.maxUploadMb}
                  disabled={!isAdmin || saving}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    patchDraft('maxUploadMb', Number.isFinite(n) ? Math.max(1, Math.min(cap, Math.round(n))) : 1);
                  }}
                  className="input w-24 text-center font-semibold tabular-nums"
                />
                <span className="text-sm font-semibold text-soft">MB</span>
              </div>
            </div>
            <input
              type="range"
              min={1}
              max={cap}
              step={1}
              value={Math.max(1, Math.min(cap, draft.maxUploadMb))}
              disabled={!isAdmin || saving}
              onChange={(e) => patchDraft('maxUploadMb', Number(e.target.value))}
              className="mt-4 w-full cursor-pointer accent-[var(--primary)]"
              aria-label="Maximum upload size slider"
            />
            <div className="mt-1 flex justify-between text-[11px] text-muted">
              <span>1 MB</span>
              <span>{cap} MB</span>
            </div>
          </div>

          <div className="flex items-start justify-between gap-4 py-4">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-ink">Group creation</p>
              <p className="mt-1 text-sm leading-relaxed text-muted">Let members create new group chats with their contacts.</p>
            </div>
            <Toggle checked={draft.allowGroupCreation} onChange={(v) => patchDraft('allowGroupCreation', v)} disabled={!isAdmin || saving} label="Group creation" />
          </div>

          <div className="flex items-start justify-between gap-4 py-4">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-ink">Group calls</p>
              <p className="mt-1 text-sm leading-relaxed text-muted">Allow voice and video calls inside group conversations. One-to-one calls are unaffected.</p>
            </div>
            <Toggle checked={draft.groupCallsEnabled} onChange={(v) => patchDraft('groupCallsEnabled', v)} disabled={!isAdmin || saving} label="Group calls" />
          </div>
        </div>
      </section>

      {formError && (
        <div className="flex items-start gap-2 rounded-2xl border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-medium text-danger">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" />
          <span>{formError}</span>
        </div>
      )}

      {isAdmin && (
        <div className="flex flex-col-reverse items-stretch justify-between gap-3 sm:flex-row sm:items-center">
          <p className="text-xs leading-relaxed text-muted">Changes take effect immediately for everyone and are recorded in the security log.</p>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              className="btn-secondary"
              disabled={!dirty || saving}
              onClick={() => {
                setDraft(settings);
                setFormError(null);
              }}
            >
              <RotateCcw size={15} /> Reset
            </button>
            <button type="button" className="btn-primary" disabled={!dirty || saving} onClick={() => void save()}>
              {saving ? <Spinner size={15} /> : <CheckCircle2 size={15} />} Save changes
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
