import { useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Eye, EyeOff, Lock, MessageSquareText, PhoneCall, ShieldCheck, Sparkles } from 'lucide-react';
import { LogoMark } from '@/components/ui';
import { cn } from '@/lib/utils';

export function AuthLayout({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string;
  subtitle?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div className="grid min-h-dvh w-full bg-canvas lg:grid-cols-[1.02fr_1fr]">
      <aside className="relative hidden overflow-hidden brand-gradient p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="pointer-events-none absolute -right-24 -top-24 h-96 w-96 rounded-full bg-white/10 blur-2xl" />
        <div className="pointer-events-none absolute -bottom-32 -left-20 h-[26rem] w-[26rem] rounded-full bg-black/15 blur-3xl" />
        <div className="pointer-events-none absolute right-16 top-1/3 h-40 w-40 rounded-full border border-white/20" />
        <div className="pointer-events-none absolute right-28 top-[38%] h-24 w-24 rounded-full border border-white/15" />

        <Link to="/" className="relative inline-flex w-fit items-center gap-3">
          <LogoMark size={40} className="rounded-2xl shadow-lg ring-1 ring-white/25" />
          <span className="font-display text-2xl font-extrabold tracking-[-0.045em]">
            Veyra<span className="text-white/60">.</span>
          </span>
        </Link>

        <div className="relative max-w-lg">
          <span className="inline-flex items-center gap-2 rounded-full bg-white/12 px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-white/85 ring-1 ring-white/20">
            <Sparkles size={13} /> Thoughtful messaging
          </span>
          <h2 className="mt-5 font-display text-[2.6rem] font-extrabold leading-[1.06] tracking-[-0.04em]">
            Conversations,
            <br />
            beautifully connected.
          </h2>
          <p className="mt-4 max-w-md text-[15px] leading-relaxed text-white/80">
            Real-time chats, groups, crystal-clear calls and effortless file sharing — all in one calm, focused place built for the people who matter.
          </p>
          <ul className="mt-8 space-y-3.5 text-sm text-white/90">
            <li className="flex items-center gap-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/12 ring-1 ring-white/20">
                <MessageSquareText size={17} />
              </span>
              Instant messages with replies, reactions and edits
            </li>
            <li className="flex items-center gap-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/12 ring-1 ring-white/20">
                <PhoneCall size={17} />
              </span>
              Voice &amp; video calls that feel like you’re there
            </li>
            <li className="flex items-center gap-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/12 ring-1 ring-white/20">
                <ShieldCheck size={17} />
              </span>
              Thoughtful privacy controls, on by default
            </li>
          </ul>
        </div>

        <p className="relative text-xs text-white/60">© {new Date().getFullYear()} Veyra. Crafted for meaningful conversations.</p>
      </aside>

      <main className="relative flex min-h-dvh flex-col px-5 py-6 sm:px-10 sm:py-8">
        <div className="flex items-center justify-between lg:justify-end">
          <Link to="/" className="inline-flex items-center gap-2.5 lg:hidden">
            <LogoMark size={32} />
            <span className="font-display text-xl font-extrabold tracking-[-0.045em] text-ink">
              Veyra<span className="text-accent">.</span>
            </span>
          </Link>
          <Link to="/" className="text-sm font-semibold text-muted transition hover:text-ink">
            ← Back to home
          </Link>
        </div>

        <div className="mx-auto flex w-full max-w-[26rem] flex-1 flex-col justify-center py-8">
          <div className="animate-fade-up">
            <h1 className="font-display text-[1.9rem] font-extrabold leading-tight tracking-[-0.035em] text-ink">{title}</h1>
            {subtitle && <p className="mt-2 text-[15px] leading-relaxed text-muted">{subtitle}</p>}
            <div className="mt-7">{children}</div>
          </div>
          {footer && <div className="mt-7 text-center text-sm text-muted">{footer}</div>}
        </div>
      </main>
    </div>
  );
}

export function FormError({ children }: { children?: ReactNode }) {
  if (!children) return null;
  return (
    <div className="rounded-xl border border-danger/25 bg-danger-soft px-3.5 py-2.5 text-sm font-medium text-danger animate-fade-in" role="alert">
      {children}
    </div>
  );
}

export function FormInfo({ children }: { children?: ReactNode }) {
  if (!children) return null;
  return (
    <div className="rounded-xl border border-success/25 bg-success-soft px-3.5 py-2.5 text-sm font-medium text-success animate-fade-in" role="status">
      {children}
    </div>
  );
}

type PasswordInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & {
  showToggle?: boolean;
};

export function PasswordInput({ className, showToggle = true, ...rest }: PasswordInputProps) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <input {...rest} type={visible ? 'text' : 'password'} className={cn('input pr-11', className)} />
      {showToggle && (
        <button
          type="button"
          tabIndex={-1}
          onClick={() => setVisible((v) => !v)}
          className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-muted transition hover:bg-surface2 hover:text-ink"
          aria-label={visible ? 'Hide password' : 'Show password'}
        >
          {visible ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
      )}
    </div>
  );
}

export function passwordScore(password: string): { score: number; label: string; hints: string[] } {
  const hints: string[] = [];
  if (password.length < 10) hints.push('at least 10 characters');
  if (!/[A-Za-z]/.test(password)) hints.push('a letter');
  if (!/[0-9]/.test(password)) hints.push('a number');
  if (password.length >= 10 && !/[^A-Za-z0-9]/.test(password)) hints.push('a symbol for extra strength');
  let score = 0;
  if (password.length >= 10) score += 1;
  if (password.length >= 14) score += 1;
  if (/[A-Z]/.test(password) && /[a-z]/.test(password)) score += 1;
  if (/[0-9]/.test(password)) score += 1;
  if (/[^A-Za-z0-9]/.test(password)) score += 1;
  const labels = ['Too short', 'Weak', 'Fair', 'Good', 'Strong', 'Excellent'];
  return { score: Math.min(5, score), label: labels[Math.min(5, score)], hints };
}

export function PasswordStrength({ password }: { password: string }) {
  if (!password) return null;
  const { score, label, hints } = passwordScore(password);
  const colors = ['bg-danger', 'bg-danger', 'bg-warning', 'bg-warning', 'bg-success', 'bg-success'];
  return (
    <div className="mt-2">
      <div className="flex gap-1">
        {[0, 1, 2, 3, 4].map((i) => (
          <span key={i} className={cn('h-1.5 flex-1 rounded-full transition-colors', i < score ? colors[score] : 'bg-surface3')} />
        ))}
      </div>
      <p className="mt-1.5 text-xs text-muted">
        <span className="font-semibold text-soft">{label}</span>
        {hints.length > 0 && <> · add {hints.slice(0, 2).join(' and ')}</>}
      </p>
    </div>
  );
}

export function FieldError({ children }: { children?: ReactNode }) {
  if (!children) return null;
  return <p className="mt-1.5 text-xs font-medium text-danger">{children}</p>;
}

export function LockIcon() {
  return <Lock size={15} />;
}
