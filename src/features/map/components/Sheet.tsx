import type { ReactNode } from 'react';

/** Bottom sheet minimal (ui.tsx nu are încă Sheet; se poate muta acolo). */
export default function Sheet({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
  return (
    <div className={`absolute inset-x-0 bottom-0 z-[1100] transition-transform duration-200 ${open ? 'translate-y-0' : 'pointer-events-none invisible translate-y-full'}`}>
      <div className="rounded-t-2xl border-t border-line bg-surface text-white shadow-[0_-4px_20px_rgba(0,0,0,.45)]">
        <button aria-label="Închide" onClick={onClose} className="mx-auto flex h-6 w-full items-center justify-center">
          <span className="h-1.5 w-10 rounded-full bg-line" />
        </button>
        <div className="px-4 pb-4">{children}</div>
      </div>
    </div>
  );
}
