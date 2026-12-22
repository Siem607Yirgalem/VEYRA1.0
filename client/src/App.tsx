import { useEffect, useRef } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { RefreshCw, WifiOff } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { startSocketBridge } from '@/lib/socketBridge';
import { LogoMark, Spinner, Toasts } from '@/components/ui';
import AppShell from '@/components/AppShell';
import LandingPage from '@/pages/LandingPage';
import LoginPage from '@/pages/auth/LoginPage';
import RegisterPage from '@/pages/auth/RegisterPage';
import ForgotPasswordPage from '@/pages/auth/ForgotPasswordPage';
import ResetPasswordPage from '@/pages/auth/ResetPasswordPage';
import VerifyEmailPage from '@/pages/auth/VerifyEmailPage';
import InvitePage from '@/pages/InvitePage';
import ChatsPage from '@/pages/ChatsPage';
import ContactsPage from '@/pages/ContactsPage';
import CallsPage from '@/pages/CallsPage';
import InvitationsPage from '@/pages/InvitationsPage';
import SettingsPage from '@/pages/SettingsPage';
import AdminPage from '@/pages/AdminPage';
import NotFoundPage from '@/pages/NotFoundPage';

function SplashScreen() {
  return (
    <div className="relative flex h-dvh w-full flex-col items-center justify-center overflow-hidden bg-canvas">
      <div className="pointer-events-none absolute -left-32 -top-32 h-96 w-96 rounded-full bg-primary/20 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-40 -right-24 h-[28rem] w-[28rem] rounded-full bg-accent/20 blur-3xl" />
      <div className="relative flex flex-col items-center">
        <div className="animate-float">
          <LogoMark size={72} className="shadow-lift rounded-[22px]" />
        </div>
        <h1 className="mt-6 font-display text-3xl font-extrabold tracking-[-0.045em] text-ink">
          Veyra<span className="text-accent">.</span>
        </h1>
        <p className="mt-2 text-sm font-medium text-muted">Conversations, beautifully connected.</p>
        <div className="mt-8 flex items-center gap-2 text-sm text-muted">
          <Spinner size={16} />
          <span>Warming things up…</span>
        </div>
      </div>
    </div>
  );
}

function OfflineScreen({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="flex h-dvh w-full flex-col items-center justify-center bg-canvas px-6 text-center">
      <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-danger-soft text-danger">
        <WifiOff size={28} />
      </div>
      <h1 className="font-display text-2xl font-bold text-ink">We can’t reach Veyra right now</h1>
      <p className="mt-2 max-w-sm text-sm leading-relaxed text-muted">
        The server didn’t respond. Check your connection, or try again in a moment — your conversations will be right here when you’re back.
      </p>
      <button type="button" className="btn-primary mt-6" onClick={onRetry}>
        <RefreshCw size={16} />
        Try again
      </button>
    </div>
  );
}

/** Opens the realtime connection while a user is signed in and keeps tab state in sync. */
function useRealtimeSession() {
  const navigate = useNavigate();
  useEffect(() => {
    const stop = startSocketBridge();

    const onOpenConversation = (event: Event) => {
      const id = (event as CustomEvent<{ conversationId?: string }>).detail?.conversationId;
      if (id) navigate(`/app/chats/${id}`);
    };
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      const state = useAppStore.getState();
      if (state.activeId) void state.openConversation(state.activeId);
      if (state.user) void state.loadNotifications(true);
    };
    window.addEventListener('veyra:open-conversation', onOpenConversation);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('veyra:open-conversation', onOpenConversation);
      document.removeEventListener('visibilitychange', onVisible);
      stop();
    };
  }, [navigate]);
}

function RequireAuth() {
  const user = useAppStore((s) => s.user);
  const location = useLocation();
  useRealtimeSession();
  if (!user) {
    return <Navigate to="/login" replace state={{ from: `${location.pathname}${location.search}` }} />;
  }
  return <Outlet />;
}

function GuestOnly({ children }: { children: JSX.Element }) {
  const user = useAppStore((s) => s.user);
  if (user) return <Navigate to="/app/chats" replace />;
  return children;
}

export default function App() {
  const booted = useAppStore((s) => s.booted);
  const config = useAppStore((s) => s.config);
  const boot = useAppStore((s) => s.boot);
  const initTheme = useAppStore((s) => s.initTheme);
  const handleUnauthorized = useAppStore((s) => s.handleUnauthorized);
  const started = useRef(false);

  useEffect(() => {
    initTheme();
    if (started.current) return;
    started.current = true;
    void boot();
  }, [boot, initTheme]);

  useEffect(() => {
    const onUnauthorized = () => handleUnauthorized();
    window.addEventListener('veyra:unauthorized', onUnauthorized);
    return () => window.removeEventListener('veyra:unauthorized', onUnauthorized);
  }, [handleUnauthorized]);

  if (!booted) return <SplashScreen />;
  if (!config) {
    return (
      <>
        <OfflineScreen onRetry={() => void boot()} />
        <Toasts />
      </>
    );
  }

  return (
    <>
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route
          path="/login"
          element={
            <GuestOnly>
              <LoginPage />
            </GuestOnly>
          }
        />
        <Route
          path="/register"
          element={
            <GuestOnly>
              <RegisterPage />
            </GuestOnly>
          }
        />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/verify-email" element={<VerifyEmailPage />} />
        <Route path="/invite/:code" element={<InvitePage />} />

        <Route path="/app" element={<RequireAuth />}>
          <Route element={<AppShell />}>
            <Route index element={<Navigate to="/app/chats" replace />} />
            <Route path="chats" element={<ChatsPage />} />
            <Route path="chats/:conversationId" element={<ChatsPage />} />
            <Route path="contacts" element={<ContactsPage />} />
            <Route path="calls" element={<CallsPage />} />
            <Route path="invitations" element={<InvitationsPage />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="admin" element={<AdminPage />} />
          </Route>
        </Route>

        <Route path="*" element={<NotFoundPage />} />
      </Routes>
      <Toasts />
    </>
  );
}
