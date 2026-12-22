import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, AtSign, Check, Gift, Mail, UserRound } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { ApiClientError } from '@/lib/api';
import { Spinner } from '@/components/ui';
import { AuthLayout, FieldError, FormError, PasswordInput, PasswordStrength } from './AuthLayout';

export default function RegisterPage() {
  const register = useAppStore((s) => s.register);
  const config = useAppStore((s) => s.config);
  const authBusy = useAppStore((s) => s.authBusy);
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const inviteFromLink = params.get('invite') || (location.state as { inviteCode?: string } | null)?.inviteCode || '';

  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [inviteCode, setInviteCode] = useState(inviteFromLink);
  const [showInvite, setShowInvite] = useState(Boolean(inviteFromLink));
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const registrationOpen = config?.registrationEnabled !== false;

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const fe: Record<string, string> = {};
    if (name.trim().length < 2) fe.name = 'Please enter your name.';
    const uname = username.trim().toLowerCase();
    if (uname.length < 3) fe.username = 'Username must be at least 3 characters.';
    else if (!/^[a-z0-9_]+$/.test(uname)) fe.username = 'Use only letters, numbers and underscores.';
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) fe.email = 'Enter a valid email address.';
    if (password.length < 10) fe.password = 'Use at least 10 characters.';
    else if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) fe.password = 'Include at least one letter and one number.';
    if (confirm !== password) fe.confirm = 'Passwords don’t match yet.';
    setFieldErrors(fe);
    if (Object.keys(fe).length > 0) return;
    setError(null);
    try {
      const res = await register({
        name: name.trim(),
        username: uname,
        email: email.trim().toLowerCase(),
        password,
        inviteCode: inviteCode.trim() || undefined,
      });
      navigate('/verify-email', {
        replace: true,
        state: { email: res.user.email, devVerificationUrl: res.devVerificationUrl, fresh: true },
      });
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Something went wrong. Please try again.');
    }
  };

  const usernameValid = /^[a-z0-9_]{3,30}$/.test(username.trim().toLowerCase());

  return (
    <AuthLayout
      title="Create your account"
      subtitle="A calmer place for the conversations that matter. It only takes a minute."
      footer={
        <>
          Already have an account?{' '}
          <Link to="/login" className="font-semibold text-primary hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        {!registrationOpen && (
          <div className="rounded-xl border border-warning/30 bg-warning-soft px-3.5 py-2.5 text-sm font-medium text-warning">
            New registrations are paused right now. Enter an invite code below if you received one from a friend.
          </div>
        )}
        <FormError>{error}</FormError>

        <div>
          <label className="label" htmlFor="reg-name">
            Full name
          </label>
          <div className="relative">
            <UserRound size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
            <input
              id="reg-name"
              autoComplete="name"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Maya Chen"
              className="input pl-10"
              aria-invalid={Boolean(fieldErrors.name)}
            />
          </div>
          <FieldError>{fieldErrors.name}</FieldError>
        </div>

        <div>
          <label className="label" htmlFor="reg-username">
            Username
          </label>
          <div className="relative">
            <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-semibold text-muted">@</span>
            <input
              id="reg-username"
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/\s+/g, ''))}
              placeholder="mayachen"
              className="input pl-8 pr-9"
              aria-invalid={Boolean(fieldErrors.username)}
            />
            {usernameValid && (
              <span className="absolute right-3 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full bg-success-soft text-success">
                <Check size={12} strokeWidth={3} />
              </span>
            )}
          </div>
          <FieldError>{fieldErrors.username}</FieldError>
          <p className="mt-1.5 text-xs text-muted">Friends can find and add you with this. Letters, numbers and underscores only.</p>
        </div>

        <div>
          <label className="label" htmlFor="reg-email">
            Email address
          </label>
          <div className="relative">
            <Mail size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
            <input
              id="reg-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="input pl-10"
              aria-invalid={Boolean(fieldErrors.email)}
            />
          </div>
          <FieldError>{fieldErrors.email}</FieldError>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="reg-password">
              Password
            </label>
            <PasswordInput
              id="reg-password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 10 characters"
              aria-invalid={Boolean(fieldErrors.password)}
            />
            <PasswordStrength password={password} />
            <FieldError>{fieldErrors.password}</FieldError>
          </div>
          <div>
            <label className="label" htmlFor="reg-confirm">
              Confirm password
            </label>
            <PasswordInput
              id="reg-confirm"
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              placeholder="Repeat password"
              aria-invalid={Boolean(fieldErrors.confirm)}
            />
            <FieldError>{fieldErrors.confirm}</FieldError>
          </div>
        </div>

        {showInvite ? (
          <div>
            <label className="label" htmlFor="reg-invite">
              Invite code <span className="normal-case tracking-normal text-muted">(optional)</span>
            </label>
            <div className="relative">
              <Gift size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
              <input
                id="reg-invite"
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                placeholder="e.g. WELCOME2VEYRA"
                className="input pl-10 uppercase tracking-wider"
              />
            </div>
            <p className="mt-1.5 text-xs text-muted">Have an invite from a friend? Add it and you’ll be connected automatically.</p>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setShowInvite(true)}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline"
          >
            <Gift size={15} /> I have an invite code
          </button>
        )}

        <button type="submit" className="btn-primary btn-lg w-full" disabled={authBusy}>
          {authBusy ? <Spinner size={17} /> : <ArrowRight size={17} />}
          {authBusy ? 'Creating your account…' : 'Create account'}
        </button>
        <p className="text-center text-xs leading-relaxed text-muted">
          By joining you agree to keep Veyra a kind, respectful place for everyone.
        </p>
      </form>
    </AuthLayout>
  );
}
