import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AlertTriangle, CheckCircle2, Clock, Droplets, FileWarning, MessageSquare, RefreshCw, Scale, Users, Wallet, XCircle } from 'lucide-react';
import { Card, ErrorBlock, LoadingBlock, PageHeader, StatCard } from '../components/ui';
import { useApi } from '../hooks/useApi';
import { get } from '../services/api';
import { fcfa, num, shortDay } from '../lib/format';
import type { Overview } from '../services/types';

interface Evo { date: string; success: number; failed: number; pending: number; collected: number }
interface Op { operator: string; label: string; payments: number; successful: number; collected: number }
interface InvS { status: string; label: string; count: number; amount: number }
interface Col { period: string; amount: number; count: number }

const OP_COLORS: Record<string, string> = { ORANGE_MONEY: '#ea580c', WAVE: '#1d4ed8', FREE_MONEY: '#7c3aed' };
const INV_COLORS: Record<string, string> = { PENDING: '#d97706', PAID: '#0d9488', OVERDUE: '#e11d48', CANCELLED: '#94a3b8' };
const GRAN = [{ v: 'day', l: 'Jour', n: 14 }, { v: 'week', l: 'Semaine', n: 12 }, { v: 'month', l: 'Mois', n: 12 }] as const;

export default function Dashboard() {
  const [gran, setGran] = useState<(typeof GRAN)[number]>(GRAN[0]);
  const R = { refreshMs: 15000 };
  const ov = useApi(() => get<Overview>('/stats/overview'), [], R);
  const evo = useApi(() => get<Evo[]>('/stats/payments-evolution', { days: 14 }), [], R);
  const ops = useApi(() => get<Op[]>('/stats/operators'), [], R);
  const inv = useApi(() => get<InvS[]>('/stats/invoices-status'), [], R);
  const col = useApi(() => get<Col[]>('/stats/collections', { granularity: gran.v, periods: gran.n }), [gran.v], R);

  if (ov.loading && !ov.data) return <LoadingBlock />;
  if (ov.error || !ov.data) return <ErrorBlock message={ov.error ?? 'Données indisponibles'} onRetry={ov.reload} />;
  const o = ov.data;
  const rate = o.paymentsToday ? Math.round((o.successToday / o.paymentsToday) * 100) : null;

  return (
    <>
      <PageHeader title="Tableau de bord" subtitle="Indicateurs calculés en direct depuis la base — rafraîchis toutes les 15 s"
        actions={<button className="btn-secondary" onClick={() => { void ov.reload(); void evo.reload(); void ops.reload(); void inv.reload(); void col.reload(); }}><RefreshCw className="h-4 w-4" />Actualiser</button>} />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={<Wallet className="h-5 w-5" />} label="Encaissé aujourd'hui" value={fcfa(o.collectedToday)} hint={`${num(o.successToday)} paiement(s) réussi(s)`} tone="green" />
        <StatCard icon={<CheckCircle2 className="h-5 w-5" />} label="Taux de réussite du jour" value={rate == null ? '—' : `${rate} %`} hint={`${num(o.paymentsToday)} tentative(s) aujourd'hui`} />
        <StatCard icon={<Clock className="h-5 w-5" />} label="Paiements en attente" value={num(o.pendingPayments)} hint={`${num(o.failedPayments)} échoué(s)/expiré(s) au total`} tone="amber" />
        <StatCard icon={<FileWarning className="h-5 w-5" />} label="Factures impayées" value={num(o.unpaidInvoices)} hint={fcfa(o.unpaidAmount)} tone="red" />
        <StatCard icon={<Wallet className="h-5 w-5" />} label="Total encaissé" value={fcfa(o.collectedTotal)} hint={`${num(o.successfulPayments)} paiements`} tone="green" />
        <StatCard icon={<Users className="h-5 w-5" />} label="Abonnés" value={num(o.subscribers)} hint={`${num(o.invoicesIssued)} factures émises`} />
        <Link to="/fuites"><StatCard icon={<Droplets className="h-5 w-5" />} label="Signalements de fuites" value={num(o.leakReports)} hint={`${num(o.leakReportsNew)} nouveau(x)`} tone="amber" /></Link>
        <Link to="/rapprochement"><StatCard icon={<Scale className="h-5 w-5" />} label="Écarts de rapprochement ouverts" value={num(o.openDiscrepancies)} hint={o.openDiscrepancies ? 'À traiter' : 'Aucun écart ouvert'} tone={o.openDiscrepancies ? 'red' : 'green'} /></Link>
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <Card title="Paiements par jour (14 j)" className="xl:col-span-2">
          {evo.data ? (
            <div className="h-72">
              <ResponsiveContainer>
                <BarChart data={evo.data.map((d) => ({ ...d, day: shortDay(d.date) }))}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="day" tick={{ fontSize: 12 }} /><YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                  <Tooltip /><Legend />
                  <Bar dataKey="success" name="Réussis" stackId="a" fill="#0d9488" />
                  <Bar dataKey="pending" name="En attente" stackId="a" fill="#d97706" />
                  <Bar dataKey="failed" name="Échoués / expirés" stackId="a" fill="#e11d48" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : <LoadingBlock />}
        </Card>

        <Card title="Répartition par opérateur">
          {ops.data ? (
            ops.data.every((x) => x.payments === 0) ? <p className="py-16 text-center text-sm text-slate-500">Aucun paiement</p> : (
              <>
                <div className="h-52">
                  <ResponsiveContainer>
                    <PieChart>
                      <Pie data={ops.data} dataKey="payments" nameKey="label" innerRadius={48} outerRadius={80} paddingAngle={2}>
                        {ops.data.map((d) => <Cell key={d.operator} fill={OP_COLORS[d.operator]} />)}
                      </Pie>
                      <Tooltip />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <ul className="mt-2 space-y-1.5 text-sm">
                  {ops.data.map((d) => (
                    <li key={d.operator} className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{ background: OP_COLORS[d.operator] }} />{d.label}</span>
                      <span className="tabular-nums text-slate-500">{num(d.payments)} · {fcfa(d.collected)}</span>
                    </li>
                  ))}
                </ul>
              </>
            )
          ) : <LoadingBlock />}
        </Card>

        <Card title="Encaissements" className="xl:col-span-2"
          actions={<div className="flex rounded-lg bg-slate-100 p-0.5 text-xs" role="tablist">{GRAN.map((g) => (
            <button key={g.v} role="tab" aria-selected={g.v === gran.v} onClick={() => setGran(g)} className={`rounded-md px-3 py-1 font-medium ${g.v === gran.v ? 'bg-white text-brand-800 shadow-sm' : 'text-slate-500'}`}>{g.l}</button>))}</div>}>
          {col.data ? (
            col.data.length === 0 ? <p className="py-16 text-center text-sm text-slate-500">Aucun encaissement</p> : (
              <div className="h-64">
                <ResponsiveContainer>
                  <LineChart data={col.data.map((d) => ({ ...d, label: shortDay(d.period) }))}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                    <YAxis tick={{ fontSize: 12 }} tickFormatter={(v) => `${Math.round(v / 1000)} k`} />
                    <Tooltip formatter={(v: number) => fcfa(v)} />
                    <Line type="monotone" dataKey="amount" name="Encaissé" stroke="#1d4ed8" strokeWidth={2.5} dot={{ r: 3 }} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )
          ) : <LoadingBlock />}
        </Card>

        <Card title="Factures par statut">
          {inv.data ? (
            <ul className="space-y-3">
              {inv.data.map((s) => {
                const total = inv.data!.reduce((a, x) => a + x.count, 0) || 1;
                return (
                  <li key={s.status}>
                    <div className="mb-1 flex justify-between text-sm"><span className="text-slate-700">{s.label}</span><span className="tabular-nums text-slate-500">{s.count} · {fcfa(s.amount)}</span></div>
                    <div className="h-2 rounded-full bg-slate-100"><div className="h-2 rounded-full" style={{ width: `${(s.count / total) * 100}%`, background: INV_COLORS[s.status] }} /></div>
                  </li>
                );
              })}
            </ul>
          ) : <LoadingBlock />}
          <div className="mt-5 grid grid-cols-3 gap-2 border-t border-slate-100 pt-4 text-center text-xs text-slate-500">
            <div><MessageSquare className="mx-auto mb-1 h-4 w-4 text-brand-600" /><b className="block text-base text-slate-800">{num(o.smsSent)}</b>SMS envoyés</div>
            <div><XCircle className="mx-auto mb-1 h-4 w-4 text-rose-500" /><b className="block text-base text-slate-800">{num(o.failedPayments)}</b>Échecs</div>
            <div><AlertTriangle className="mx-auto mb-1 h-4 w-4 text-amber-500" /><b className="block text-base text-slate-800">{num(o.pendingPayments)}</b>En attente</div>
          </div>
        </Card>
      </div>
    </>
  );
}
