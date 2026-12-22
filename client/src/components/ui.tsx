import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, Check, CheckCircle2, Info, Loader2, X } from 'lucide-react';
import { cn, initials, avatarPalette } from '@/lib/utils';
import { useAppStore } from '@/store/useAppStore';

export function LogoMark({ size = 36, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" className={cn('shrink-0', className)} aria-hidden="true">
      <defs>
        <linearGradient id="veyra-logo-grad" x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#5A4FEA" />
          <stop offset="0.55" stopColor="#7B5CF5" />
          <stop offset="1" stopColor="#FF7A59" />
        </linearGradient>
      </defs>
      <rect width="48" height="48" rx="15" fill="url(#veyra-logo-grad)" />
      <path
        d="M13.5 16.5c0-2.6 2.1-4.7 4.7-4.7h11.6c2.6 0 4.7 2.1 4.7 4.7v9.1c0 2.6-2.1 4.7-4.7 4.7h-6.3l-5.5 4.3c-.9.7-2.3 0-2.3-1.2v-3.5c-1.3-.8-2.2-2.2-2.2-3.8v-9.6Z"
        fill="#fff"
        fillOpacity=".97"
      />
      <path d="M19 16.4l4.6 9.6 4.6-9.6" fill="none" stroke="#5A4FEA" strokeWidth="2.9" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Brand({ size = 36, className, wordClassName }: { size?: number; className?: string; wordClassName?: string }) {
  return (
    <div className={cn('inline-flex items-center gap-2.5', className)}>
      <LogoMark size={size} />
      <span className={cn('font-display text-[22px] font-extrabold leading-none tracking-[-0.045em] text-ink', wordClassName)}>
        Veyra<span className="text-accent">.</span>
      </span>
    </div>
  );
}

export function Spinner({ size = 18, className }: { size?: number; className?: string }) {
  return <Loader2 size={size} className={cn('animate-spin', className)} aria-hidden="true" />;
}

export function Avatar({
  name,
  src,
  size = 40,
  online,
  showStatus = false,
  className,
  rounded = 'full',
  seed,
}: {
  name: string;
  src?: string | null;
  size?: number;
  online?: boolean;
  showStatus?: boolean;
  className?: string;
  rounded?: 'full' | 'xl' | '2xl';
  seed?: string;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  const [from, to] = avatarPalette(seed || name || 'Veyra');
  const radius = rounded === 'full' ? '9999px' : rounded === '2xl' ? '24%' : '30%';
  const style: CSSProperties = {
    width: size,
    height: size,
    borderRadius: radius,
    background: `linear-gradient(135deg, ${from}, ${to})`,
    fontSize: Math.max(10, Math.round(size * 0.36)),
  };
  const showImage = src && !failed;
  return (
    <span className={cn('relative inline-flex shrink-0 select-none', className)} style={{ width: size, height: size }}>
      {showImage ? (
        <img
          src={src}
          alt={name}
          loading="lazy"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
          style={{ borderRadius: radius }}
          draggable={false}
        />
      ) : (
        <span
          className="flex h-full w-full items-center justify-center font-display font-bold tracking-[-0.02em] text-white"
          style={style}
          aria-label={name}
        >
          {initials(name)}
        </span>
      )}
      {showStatus && (
        <span
          className={cn(
            'absolute bottom-0 right-0 block rounded-full border-[2.5px] border-surface',
            online ? 'bg-success' : 'bg-muted',
          )}
          style={{ width: Math.max(10, Math.round(size * 0.3)), height: Math.max(10, Math.round(size * 0.3)) }}
        />
      )}
    </span>
  );
}

const modalSizes: Record<string, string> = {
  sm: 'sm:max-w-sm',
  md: 'sm:max-w-md',
  lg: 'sm:max-w-lg',
  xl: 'sm:max-w-2xl',
  '2xl': 'sm:max-w-4xl',
};

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  size = 'md',
  bodyClassName,
  hideClose,
}: {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  subtitle?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: keyof typeof modalSizes;
  bodyClassName?: string;
  hideClose?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
    };
  }, [open, onClose]);

  if (!open) return null;
  return createPortal(
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="presentation"
    >
      <div className={cn('modal-panel flex max-h-[92dvh] flex-col', modalSizes[size])} role="dialog" aria-modal="true">
        {(title || !hideClose) && (
          <div className="flex items-start justify-between gap-4 px-6 pb-2 pt-5">
            <div className="min-w-0">
              {title && <h2 className="font-display text-xl font-bold tracking-[-0.03em] text-ink">{title}</h2>}
              {subtitle && <p className="mt-1 text-sm leading-relaxed text-muted">{subtitle}</p>}
            </div>
            {!hideClose && (
              <button type="button" className="icon-btn -mr-2 -mt-1" onClick={onClose} aria-label="Close dialog">
                <X size={18} />
              </button>
            )}
          </div>
        )}
        <div className={cn('scroll-thin min-h-0 flex-1 overflow-y-auto px-6 py-4', bodyClassName)}>{children}</div>
        {footer && <div className="flex items-center justify-end gap-2 border-t border-line px-6 py-4">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  danger,
  loading,
  onConfirm,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  message?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  loading?: boolean;
  onConfirm: () => void | Promise<void>;
  onClose: () => void;
  children?: ReactNode;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      size="sm"
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={loading}>
            {cancelLabel}
          </button>
          <button
            type="button"
            className={danger ? 'btn-danger' : 'btn-primary'}
            disabled={loading}
            onClick={() => void onConfirm()}
          >
            {loading && <Spinner size={15} />}
            {confirmLabel}
          </button>
        </>
      }
    >
      {message && <div className="text-sm leading-relaxed text-soft">{message}</div>}
      {children}
    </Modal>
  );
}

export function Toggle({
  checked,
  onChange,
  disabled,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  label?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-200 disabled:opacity-50',
        checked ? 'bg-primary' : 'bg-surface3',
      )}
    >
      <span
        className={cn(
          'inline-block h-[18px] w-[18px] rounded-full bg-white shadow-sm transition-transform duration-200',
          checked ? 'translate-x-[23px]' : 'translate-x-[3px]',
        )}
      />
    </button>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center px-6 py-10 text-center', className)}>
      <div className="relative mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-primary-soft text-primary">
        <span className="absolute -right-1.5 -top-1.5 h-3.5 w-3.5 rounded-full bg-accent" />
        {icon}
      </div>
      <h3 className="font-display text-base font-bold text-ink">{title}</h3>
      {description && <p className="mt-1.5 max-w-xs text-sm leading-relaxed text-muted">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function ImageLightbox({ src, alt, onClose }: { src: string | null; alt: string; onClose: () => void }) {
  useEffect(() => {
    if (!src) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [src, onClose]);
  if (!src) return null;
  return createPortal(
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/88 p-4 backdrop-blur-sm animate-fade-in"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
    >
      <button
        type="button"
        onClick={onClose}
        className="absolute right-4 top-4 z-10 flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-white transition hover:bg-white/20"
        aria-label="Close image preview"
      >
        <X size={22} />
      </button>
      <img src={src} alt={alt} className="max-h-[88dvh] max-w-[94vw] rounded-2xl object-contain shadow-2xl animate-scale-in" />
      <div className="absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full bg-black/45 px-4 py-1.5 text-xs font-medium text-white/90 backdrop-blur">
        {alt}
      </div>
    </div>,
    document.body,
  );
}

export function Toasts() {
  const toasts = useAppStore((s) => s.toasts);
  const dismiss = useAppStore((s) => s.dismissToast);
  if (toasts.length === 0) return null;
  return createPortal(
    <div className="pointer-events-none fixed right-4 top-4 z-[130] flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-2">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className="pointer-events-auto flex items-start gap-3 rounded-2xl border border-line bg-surface px-4 py-3 shadow-lift animate-slide-in-right"
          role="status"
        >
          <span
            className={cn(
              'mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full',
              toast.kind === 'success' && 'bg-success-soft text-success',
              toast.kind === 'error' && 'bg-danger-soft text-danger',
              toast.kind === 'info' && 'bg-primary-soft text-primary',
            )}
          >
            {toast.kind === 'success' ? <CheckCircle2 size={15} /> : toast.kind === 'error' ? <AlertCircle size={15} /> : <Info size={15} />}
          </span>
          <p className="flex-1 text-sm font-medium leading-snug text-ink">{toast.message}</p>
          <button type="button" className="icon-btn-sm -mr-1 -mt-0.5" onClick={() => dismiss(toast.id)} aria-label="Dismiss notification">
            <X size={14} />
          </button>
        </div>
      ))}
    </div>,
    document.body,
  );
}

export function Checkbox({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode }) {
  return (
    <button type="button" onClick={() => onChange(!checked)} className="flex items-center gap-2 text-left text-sm text-soft">
      <span
        className={cn(
          'flex h-[18px] w-[18px] items-center justify-center rounded-md border transition',
          checked ? 'border-primary bg-primary text-primary-contrast' : 'border-line-strong bg-surface',
        )}
      >
        {checked && <Check size={12} strokeWidth={3} />}
      </span>
      {label}
    </button>
  );
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <h3 className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted">{children}</h3>
      {action}
    </div>
  );
}
