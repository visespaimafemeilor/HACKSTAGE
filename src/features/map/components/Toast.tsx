import { useEffect } from 'react';

export type ToastMsg = { id: number; text: string; tone?: 'info' | 'error' | 'success' };

/** Toast minimal (ui.tsx nu are încă Toast; se poate muta acolo). */
export default function Toast({ msg, onDone }: { msg: ToastMsg | null; onDone: () => void }) {
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(onDone, 2800);
    return () => clearTimeout(t);
  }, [msg, onDone]);
  if (!msg) return null;
  const bg = msg.tone === 'error' ? 'bg-danger text-white' : msg.tone === 'success' ? 'bg-ok text-bg' : 'bg-surface-2 text-fg';
  return (
    <div className="pointer-events-none absolute inset-x-0 z-[1200] flex justify-center px-4" style={{ top: 'calc(max(env(safe-area-inset-top), 16px) + 112px)' }}>
      <div role="status" className={`${bg} max-w-sm rounded-xl border border-line px-4 py-3 text-center text-[15px] font-medium shadow-lg`}>{msg.text}</div>
    </div>
  );
}
