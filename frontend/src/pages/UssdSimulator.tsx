import { FormEvent, useEffect, useRef, useState } from 'react';
import { Delete, Phone, PhoneOff, Scissors, Send } from 'lucide-react';
import { Card, PageHeader } from '../components/ui';
import { useToast } from '../contexts/ToastContext';
import { useApi } from '../hooks/useApi';
import { get, post } from '../services/api';
import type { Page, Subscriber, UssdResponse } from '../services/types';

interface Line { from: 'user' | 'net'; text: string; ms?: number }
const newSession = () => `sim-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'];

export default function UssdSimulator() {
  const toast = useToast();
  const subs = useApi(() => get<Page<Subscriber>>('/subscribers', { pageSize: 100 }), []);
  const [phone, setPhone] = useState('221771000001');
  const [session, setSession] = useState<string | null>(null);
  const [screen, setScreen] = useState('');
  const [state, setState] = useState<UssdResponse | null>(null);
  const [input, setInput] = useState('');
  const [log, setLog] = useState<Line[]>([]);
  const [busy, setBusy] = useState(false);
  const [elapsed, setElapsed] = useState<number | null>(null);
  const started = useRef<number>(0);
  const logEnd = useRef<HTMLDivElement>(null);

  useEffect(() => { logEnd.current?.scrollIntoView({ block: 'nearest' }); }, [log]);
  useEffect(() => {
    if (!session || state?.end) return;
    const t = setInterval(() => setElapsed(Math.round((Date.now() - started.current) / 1000)), 1000);
    return () => clearInterval(t);
  }, [session, state?.end]);

  const send = async (sid: string, text: string, label?: string) => {
    setBusy(true);
    const t0 = performance.now();
    try {
      const r = await post<UssdResponse>('/ussd', { sessionId: sid, phoneNumber: phone, input: text });
      const ms = Math.round(performance.now() - t0);
      setLog((l) => [...l, ...(label !== undefined ? [{ from: 'user' as const, text: label }] : []), { from: 'net', text: r.message, ms }]);
      setScreen(r.message); setState(r); setInput('');
    } catch (e) { toast.error(e); } finally { setBusy(false); }
  };

  const dial = () => { const sid = newSession(); setSession(sid); setLog([]); setState(null); started.current = Date.now(); setElapsed(0); void send(sid, '', '*123#'); };
  const submit = (e: FormEvent) => { e.preventDefault(); if (session && input && !state?.end) void send(session, input, input); };
  const hangup = () => { setSession(null); setScreen(''); setState(null); setElapsed(null); setLog((l) => [...l, { from: 'net', text: '— session terminée —' }]); };
  const cut = () => { setLog((l) => [...l, { from: 'net', text: '⚡ Coupure réseau simulée : la session Redis reste ouverte, recomposez *123# pour reprendre.' }]); setSession(null); setScreen(''); setState(null); setElapsed(null); };

  const active = !!session && !state?.end;
  return (
    <>
      <PageHeader title="Simulateur USSD" subtitle="Téléphone virtuel branché sur l'API réelle (Redis + PostgreSQL) — composez *123#" />
      <div className="grid gap-6 lg:grid-cols-[360px_1fr]">
        <div className="mx-auto w-full max-w-[340px]">
          <div className="rounded-[2.2rem] bg-slate-800 p-4 shadow-xl">
            <div className="mb-3 flex justify-between px-2 text-[11px] text-slate-400"><span>{phone}</span><span>{active ? `⏱ ${elapsed ?? 0} s` : 'prêt'}</span></div>
            <div className="phone-screen min-h-[250px] whitespace-pre-wrap rounded-xl border-4 border-slate-700 p-3 text-[13px] leading-snug text-slate-900" aria-live="polite">
              {screen || <span className="text-slate-600">Composez *123# pour démarrer.</span>}
              {state && <p className="mt-2 text-[10px] text-slate-600">{state.end ? '[ fin de session ]' : `[ écran ${state.paymentScreen || '·'} · ${state.language} ]`}</p>}
            </div>
            <form onSubmit={submit} className="mt-3 flex gap-2">
              <input className="flex-1 rounded-lg border-0 bg-slate-100 px-3 py-2 text-center font-mono text-sm tracking-wider text-slate-900" value={input} onChange={(e) => setInput(e.target.value)} disabled={!active || busy} placeholder={active ? 'Réponse…' : '—'} aria-label="Réponse USSD" maxLength={50} />
              <button className="rounded-lg bg-water-600 px-3 text-white disabled:opacity-40" disabled={!active || busy || !input} aria-label="Envoyer"><Send className="h-4 w-4" /></button>
            </form>
            <div className="mt-3 grid grid-cols-3 gap-2">
              {KEYS.map((k) => <button key={k} type="button" className="phone-key" onClick={() => setInput((v) => v + k)} disabled={!active}>{k}</button>)}
            </div>
            <div className="mt-3 grid grid-cols-3 gap-2">
              <button type="button" className="flex h-11 items-center justify-center rounded-xl bg-water-600 text-white disabled:opacity-40" onClick={dial} disabled={busy || active} aria-label="Appeler *123#"><Phone className="h-5 w-5" /></button>
              <button type="button" className="flex h-11 items-center justify-center rounded-xl bg-slate-600 text-white disabled:opacity-40" onClick={() => setInput((v) => v.slice(0, -1))} disabled={!active} aria-label="Effacer"><Delete className="h-5 w-5" /></button>
              <button type="button" className="flex h-11 items-center justify-center rounded-xl bg-rose-600 text-white disabled:opacity-40" onClick={hangup} disabled={!session} aria-label="Raccrocher"><PhoneOff className="h-5 w-5" /></button>
            </div>
          </div>
        </div>

        <div className="space-y-6">
          <Card title="Paramètres de l’appel">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="label" htmlFor="ph">Numéro appelant</label>
                <input id="ph" className="input font-mono" value={phone} onChange={(e) => setPhone(e.target.value)} disabled={active} />
              </div>
              <div>
                <label className="label" htmlFor="sub">Abonné de démonstration</label>
                <select id="sub" className="input" disabled={active} value="" onChange={(e) => e.target.value && setPhone(e.target.value.replace(/\D/g, ''))}>
                  <option value="">Choisir un abonné…</option>
                  {subs.data?.data.map((s) => <option key={s.id} value={s.phone}>{s.number} — {s.firstName} {s.lastName}</option>)}
                </select>
              </div>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <button className="btn-secondary" onClick={cut} disabled={!active}><Scissors className="h-4 w-4" />Simuler une coupure réseau</button>
              <p className="self-center text-xs text-slate-500">La session reste 120 s dans Redis ; recomposer *123# propose de reprendre la saisie en cours.</p>
            </div>
            <p className="mt-3 text-xs text-slate-500">Parcours de paiement : <code>2</code> → n° abonné (ex. REN001) → <code>1</code> Continuer → <code>1</code> Confirmer → opérateur → résultat.</p>
          </Card>
          <Card title="Journal de l’échange (latence mesurée côté navigateur)" padded={false}>
            <div className="max-h-96 space-y-2 overflow-y-auto p-4 font-mono text-xs">
              {log.length === 0 && <p className="text-slate-400">Aucun échange.</p>}
              {log.map((l, i) => l.from === 'user'
                ? <div key={i} className="text-right"><span className="rounded-lg bg-brand-50 px-2 py-1 text-brand-800">→ {l.text}</span></div>
                : <div key={i} className="whitespace-pre-wrap rounded-lg bg-slate-50 p-2 text-slate-700">{l.text}{l.ms != null && <span className="ml-2 text-slate-400">({l.ms} ms)</span>}</div>)}
              <div ref={logEnd} />
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}
