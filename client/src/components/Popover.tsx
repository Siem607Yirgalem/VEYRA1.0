import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';

/**
 * A lightweight, portal-based popover that anchors itself to a trigger element.
 * It flips above the trigger when there is not enough space below and closes on
 * outside clicks, Escape, scroll and resize.
 */
export function Popover({
  anchor,
  onClose,
  children,
  width = 224,
  align = 'end',
  offset = 6,
  className,
  ariaLabel,
}: {
  anchor: HTMLElement | null;
  onClose: () => void;
  children: ReactNode;
  width?: number;
  align?: 'start' | 'end' | 'center';
  offset?: number;
  className?: string;
  ariaLabel?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: 0, top: 0, ready: false });
  const open = Boolean(anchor);

  useLayoutEffect(() => {
    if (!open || !anchor) return;
    const place = () => {
      const r = anchor.getBoundingClientRect();
      const el = ref.current;
      const w = el?.offsetWidth || width;
      const h = el?.offsetHeight || 0;
      let left = align === 'end' ? r.right - w : align === 'start' ? r.left : r.left + r.width / 2 - w / 2;
      left = Math.max(8, Math.min(left, window.innerWidth - w - 8));
      let top = r.bottom + offset;
      if (top + h > window.innerHeight - 8 && r.top - offset - h > 8) {
        top = r.top - offset - h;
      }
      top = Math.max(8, Math.min(top, Math.max(8, window.innerHeight - h - 8)));
      setPos({ left, top, ready: true });
    };
    place();
    const raf = requestAnimationFrame(place);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, anchor, align, offset, width]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (ref.current?.contains(target)) return;
      if (anchor?.contains(target)) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, anchor, onClose]);

  if (!open) return null;
  return createPortal(
    <div
      ref={ref}
      role="menu"
      aria-label={ariaLabel}
      className={cn('fixed z-[85] rounded-2xl border border-line bg-surface p-1.5 shadow-lift animate-scale-in', className)}
      style={{ left: pos.left, top: pos.top, width, visibility: pos.ready ? 'visible' : 'hidden' }}
    >
      {children}
    </div>,
    document.body,
  );
}
