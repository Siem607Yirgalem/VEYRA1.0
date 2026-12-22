import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, AtSign, Sparkles } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { ApiClientError } from '@/lib/api';
import { Spinner } from '@/components/ui';
import { AuthLayout, FieldError, FormError, PasswordInput } from './AuthLayout';

interface LocationState {
  from?: string;
  message?: string;
}

export default function LoginPage() {
  const login = useAppStore((s) => s.login);
  const config = useAppStore((s) => s.config);
  const authBusy = useAppStore((s) => s.authBusy);
  const navigate = useNavigate();
  const location = useLocation();
  const state = (location.state || {}) as LocationState;

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const fe: { email?: string; password?: string } = {};
    if (!email.trim()) fe.email = 'Enter your email address.';
    else if (!/^\S+@\S+\.\S+$/.test(email.trim())) fe.email = 'That email address doesn’t look right.';
    if (!password) fe.password = 'Enter your password.';
    setFieldErrors(fe);
    if (Object.keys(fe).length > 0) return;
    setError(null);
    try {
      await login(email.trim().toLowerCase(), password);
      const target = state.from && state.from.startsWith('/app') ? state.from : '/app/chats';
      navigate(target, { replace: true });
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Something went wrong. Please try again.');
    }
  };

  const useDemo = (demoEmail: string, demoPassword: string) => {
    setEmail(demoEmail);
    setPassword(demoPassword);
    setError(null);
    setFieldErrors({});
  };

  return (
    <AuthLayout
      title="Welcome back"
      subtitle="Sign in to pick up right where your conversations left off."
      footer={
        config?.registrationEnabled ? (
          <>
            New to Veyra?{' '}
            <Link to="/register" className="font-semibold text-primary hover:underline">
              Create an account
            </Link>
          </>
        ) : (
          <span>New registrations are paused right now. Ask a friend for an invite link.</span>
        )
      }
    >
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        {state.message && (
          <div className="rounded-xl border border-success/25 bg-success-soft px-3.5 py-2.5 text-sm font-medium text-success" role="status">
            {state.message}
          </div>
        )}
        <FormError>{error}</FormError>

        <div>
          <label className="label" htmlFor="login-email">
            Email address
          </label>
          <div className="relative">
            <AtSign size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
            <input
              id="login-email"
              type="email"
              autoComplete="email"
              autoFocus
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="input pl-10"
              aria-invalid={Boolean(fieldErrors.email)}
            />
          </div>
          <FieldError>{fieldErrors.email}</FieldError>
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label className="label mb-0" htmlFor="login-password">
              Password
            </label>
            <Link to="/forgot-password" className="text-xs font-semibold text-primary hover:underline">
              Forgot password?
            </Link>
          </div>
          <PasswordInput
            id="login-password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Your password"
            aria-invalid={Boolean(fieldErrors.password)}
          />
          <FieldError>{fieldErrors.password}</FieldError>
        </div>

        <button type="submit" className="btn-primary btn-lg w-full" disabled={authBusy}>
          {authBusy ? <Spinner size={17} /> : <ArrowRight size={17} />}
          {authBusy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>

      {config?.demoMode && config.demoAccounts?.length > 0 && (
        <div className="mt-6 rounded-2xl border border-line bg-surface2/70 p-4">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.12em] text-muted">
            <Sparkles size={14} className="text-accent" />
            Explore with a demo account
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-muted">Tap an account to fill in its details, then press Sign in.</p>
          <div className="mt-3 grid gap-2">
            {config.demoAccounts.map((acct) => (
              <button
                key={acct.email}
                type="button"
                onClick={() => useDemo(acct.email, acct.password)}
                className="flex items-center justify-between gap-3 rounded-xl border border-line bg-surface px-3 py-2.5 text-left transition hover:border-primary/40 hover:bg-primary-soft/40"
              >
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold text-ink">{acct.label}</span>
                  <span className="block truncate text-xs text-muted">{acct.email}</span>
                </span>
                <span className="badge badge-primary shrink-0">{acct.role}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </AuthLayout>
  );
}
