import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, MailCheck, Send } from 'lucide-react';
import { api, ApiClientError } from '@/lib/api';
import { Spinner } from '@/components/ui';
import { AuthLayout, FieldError, FormError } from './AuthLayout';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [sent, setSent] = useState<{ message: string; devResetUrl?: string } | null>(null);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) {
      setFieldError('Enter the email address linked to your account.');
      return;
    }
    setFieldError(null);
    setError(null);
    setBusy(true);
    try {
      const res = await api<{ ok: boolean; message: string; devResetUrl?: string }>('/api/auth/forgot-password', {
        method: 'POST',
        body: { email: email.trim().toLowerCase() },
        skipAuthEvent: true,
      });
      setSent({ message: res.message, devResetUrl: res.devResetUrl });
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout
      title="Reset your password"
      subtitle="Tell us the email you signed up with and we’ll send you a secure link to choose a new password."
      footer={
        <Link to="/login" className="inline-flex items-center gap-1.5 font-semibold text-primary hover:underline">
          <ArrowLeft size={15} /> Back to sign in
        </Link>
      }
    >
      {sent ? (
        <div className="space-y-4 animate-fade-up">
          <div className="flex flex-col items-center rounded-2xl border border-line bg-surface2/70 px-6 py-8 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-success-soft text-success">
              <MailCheck size={26} />
            </div>
            <h2 className="mt-4 font-display text-lg font-bold text-ink">Check your inbox</h2>
            <p className="mt-1.5 text-sm leading-relaxed text-muted">{sent.message}</p>
            <p className="mt-2 text-xs text-muted">The link expires in 60 minutes. Didn’t get it? Check spam or try again.</p>
          </div>
          {sent.devResetUrl && (
            <div className="rounded-2xl border border-dashed border-primary/40 bg-primary-soft/60 p-4">
              <p className="text-xs font-bold uppercase tracking-[0.12em] text-primary">Development mode</p>
              <p className="mt-1 text-xs leading-relaxed text-soft">
                Email delivery isn’t configured, so the reset link was written to the local outbox instead. Use it directly:
              </p>
              <a href={sent.devResetUrl} className="btn-primary btn-sm mt-3">
                Open reset link
              </a>
            </div>
          )}
          <button type="button" className="btn-secondary w-full" onClick={() => setSent(null)}>
            Use a different email
          </button>
        </div>
      ) : (
        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          <FormError>{error}</FormError>
          <div>
            <label className="label" htmlFor="forgot-email">
              Email address
            </label>
            <input
              id="forgot-email"
              type="email"
              autoComplete="email"
              autoFocus
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="input"
              aria-invalid={Boolean(fieldError)}
            />
            <FieldError>{fieldError}</FieldError>
          </div>
          <button type="submit" className="btn-primary btn-lg w-full" disabled={busy}>
            {busy ? <Spinner size={17} /> : <Send size={16} />}
            {busy ? 'Sending…' : 'Send reset link'}
          </button>
        </form>
      )}
    </AuthLayout>
  );
}
