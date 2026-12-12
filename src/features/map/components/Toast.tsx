import { useEffect } from 'react';

export type ToastMsg = { id: number; text: string; tone?: 'info' | 'error' | 'success' };

/** Toast minimal (se poate înlocui cu Toast-ul din AppShell, FE-02). */
export default function Toast({ msg, onDone }: { msg: ToastMsg | null; onDone: () => void }) {
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(onDone, 2800);
    return () => clearTimeout(t);
  }, [msg, onDone]);
  if (!msg) return null;
  const bg = msg.tone === 'error' ? 'bg-red-600' : msg.tone === 'success' ? 'bg-emerald-600' : 'bg-brand-ink';
  return (
    <div className="pointer-events-none absolute inset-x-0 z-[1200] flex justify-center px-4" style={{ top: 'calc(env(safe-area-inset-top) + 64px)' }}>
      <div role="status" className={`${bg} max-w-sm rounded-xl px-4 py-3 text-center text-[15px] font-medium text-white shadow-lg`}>{msg.text}</div>
    </div>
  );
}
