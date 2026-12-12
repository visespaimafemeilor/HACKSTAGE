import { useEffect, useRef, type ReactNode } from 'react';

/** Bottom sheet minimal: Escape îl închide, focusul intră în el când se deschide și revine la închidere. */
export default function Sheet({ open, onClose, label, children }: { open: boolean; onClose: () => void; label: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    ref.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closeRef.current(); };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if (previous && document.contains(previous)) previous.focus({ preventScroll: true });
    };
  }, [open]);

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={label}
      aria-hidden={!open}
      tabIndex={-1}
      className={`absolute inset-x-0 bottom-0 z-[1100] outline-none transition-transform duration-200 ease-out ${open ? 'translate-y-0' : 'pointer-events-none invisible translate-y-full'}`}
    >
      <div className="mx-auto max-w-md rounded-t-[26px] bg-surface text-fg shadow-[0_-2px_12px_rgba(0,0,0,.18)]">
        <div className="flex justify-end px-2 pt-2">
          <button type="button" aria-label="Închide" onClick={onClose} className="grid min-h-11 min-w-11 place-items-center rounded-full text-muted hover:text-fg">
            <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </div>
        <div className="max-h-[60dvh] overflow-y-auto px-4 pb-4">{children}</div>
      </div>
    </div>
  );
}
