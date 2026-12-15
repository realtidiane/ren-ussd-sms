import { createContext, ReactNode, useCallback, useContext, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import clsx from 'clsx';
import { errMsg } from '../services/api';

type Kind = 'success' | 'error' | 'info';
interface Toast { id: number; kind: Kind; text: string }
interface ToastApi { success: (t: string) => void; error: (e: unknown) => void; info: (t: string) => void }

const Ctx = createContext<ToastApi | null>(null);
let seq = 1;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((kind: Kind, text: string) => {
    const id = seq++;
    setToasts((t) => [...t, { id, kind, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 7000 : 4000);
  }, []);
  const api: ToastApi = {
    success: (t) => push('success', t),
    error: (e) => push('error', typeof e === 'string' ? e : errMsg(e)),
    info: (t) => push('info', t),
  };
  const Icon = { success: CheckCircle2, error: AlertTriangle, info: Info };
  return (
    <Ctx.Provider value={api}>
      {children}
      <div className="pointer-events-none fixed right-4 top-4 z-[100] flex w-[min(92vw,380px)] flex-col gap-2" role="status" aria-live="polite">
        {toasts.map((t) => {
          const I = Icon[t.kind];
          return (
            <div key={t.id} className={clsx('pointer-events-auto flex items-start gap-3 rounded-lg border bg-white p-3 text-sm shadow-lg',
              t.kind === 'success' && 'border-water-300', t.kind === 'error' && 'border-rose-300', t.kind === 'info' && 'border-brand-300')}>
              <I className={clsx('mt-0.5 h-4 w-4 shrink-0', t.kind === 'success' && 'text-water-600', t.kind === 'error' && 'text-rose-600', t.kind === 'info' && 'text-brand-600')} />
              <p className="flex-1 text-slate-700">{t.text}</p>
              <button onClick={() => setToasts((x) => x.filter((y) => y.id !== t.id))} aria-label="Fermer" className="text-slate-400 hover:text-slate-600"><X className="h-4 w-4" /></button>
            </div>
          );
        })}
      </div>
    </Ctx.Provider>
  );
}

export function useToast() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useToast hors ToastProvider');
  return c;
}
