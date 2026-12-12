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
  const bg = msg.tone === 'error' ? 'bg-danger text-white border-danger' : msg.tone === 'success' ? 'bg-accent text-on-accent border-accent' : 'bg-surface text-fg border-line';
  return (
    <div className="pointer-events-none absolute inset-x-0 z-[1200] flex justify-center px-4" style={{ top: 'calc(max(env(safe-area-inset-top), 16px) + 112px)' }}>
      <div role={msg.tone === 'error' ? 'alert' : 'status'} className={`${bg} max-w-sm rounded-full border px-5 py-2.5 text-center text-[15px] font-medium`}>{msg.text}</div>
    </div>
  );
}
