import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, RefreshCw, ShieldCheck } from 'lucide-react';
import { Card, Column, CopyButton, DataTable, ErrorBlock, LoadingBlock, Mono, PageHeader, Pagination, SearchInput, Select, StatusBadge } from '../components/ui';
import { useToast } from '../contexts/ToastContext';
import { useApi } from '../hooks/useApi';
import { usePaged } from '../hooks/usePaged';
import { get } from '../services/api';
import { dateTimeFmt, fcfa, OPERATOR_LABEL, PAYMENT_STATUS_LABEL } from '../lib/format';
import type { Payment, PaymentEvent, PaymentStatus, ProviderTx, Sms } from '../services/types';

export function Payments() {
  const nav = useNavigate();
  const [status, setStatus] = useState('');
  const [operator, setOperator] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const list = usePaged<Payment>('/payments', { status, operator, from: from ? new Date(from).toISOString() : '', to: to ? new Date(`${to}T23:59:59`).toISOString() : '' }, { refreshMs: 10000 });

  const cols: Column<Payment>[] = [
    { key: 'r', header: 'Référence', render: (p) => <span className="font-mono text-xs font-semibold text-brand-800">{p.reference}</span> },
    { key: 's', header: 'Abonné', render: (p) => (p.subscriber ? `${p.subscriber.number} — ${p.subscriber.lastName}` : '—') },
    { key: 'a', header: 'Montant', render: (p) => <b className="tabular-nums">{fcfa(p.amount)}</b> },
    { key: 'o', header: 'Opérateur', render: (p) => <StatusBadge kind="operator" value={p.operator} />, hideOnMobile: true },
    { key: 'src', header: 'Canal', render: (p) => p.source, hideOnMobile: true },
    { key: 'd', header: 'Date', render: (p) => dateTimeFmt(p.createdAt), hideOnMobile: true },
    { key: 'st', header: 'Statut', render: (p) => <StatusBadge kind="payment" value={p.status} /> },
  ];

  return (
    <>
      <PageHeader title="Paiements" subtitle="Transactions Mobile Money simulées — actualisation automatique toutes les 10 s" />
      <Card padded={false} title={<div className="flex flex-wrap items-center gap-2"><SearchInput value={list.search} onChange={list.setSearch} placeholder="Référence, clé, téléphone, abonné…" />
        <Select value={status} onChange={setStatus} placeholder="Tous les statuts" options={Object.entries(PAYMENT_STATUS_LABEL).map(([value, label]) => ({ value, label }))} />
        <Select value={operator} onChange={setOperator} placeholder="Tous les opérateurs" options={Object.entries(OPERATOR_LABEL).map(([value, label]) => ({ value, label }))} />
        <input type="date" className="input w-auto" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="Du" />
        <input type="date" className="input w-auto" value={to} onChange={(e) => setTo(e.target.value)} aria-label="Au" /></div>}>
        {list.error ? <ErrorBlock message={list.error} onRetry={list.reload} /> : (
          <>
            <DataTable columns={cols} rows={list.data?.data} loading={list.loading} onRowClick={(p) => nav(`/paiements/${p.id}`)} />
            {list.data && <Pagination page={list.page} pageSize={list.pageSize} total={list.data.total} onChange={list.setPage} />}
          </>
        )}
      </Card>
    </>
  );
}

type Detail = Payment & { events: PaymentEvent[]; sms: Sms[]; providerTx: ProviderTx | null; invoice: { reference: string; period: string; status: string } };

const STATES: PaymentStatus[] = ['CREATED', 'PENDING', 'SUCCESS', 'FAILED', 'EXPIRED'];
const POS: Record<PaymentStatus, [number, number]> = { CREATED: [20, 70], PENDING: [200, 70], SUCCESS: [400, 20], FAILED: [400, 120], EXPIRED: [200, 150] };
const FILL: Record<PaymentStatus, string> = { CREATED: '#e2e8f0', PENDING: '#fde68a', SUCCESS: '#99f6e4', FAILED: '#fecdd3', EXPIRED: '#fed7aa' };
const EDGES: [PaymentStatus, PaymentStatus][] = [['CREATED', 'PENDING'], ['PENDING', 'SUCCESS'], ['PENDING', 'FAILED'], ['PENDING', 'EXPIRED'], ['EXPIRED', 'SUCCESS']];

function StateMachine({ events, current }: { events: PaymentEvent[]; current: PaymentStatus }) {
  const visited = new Set<string>(['CREATED']);
  const used = new Set<string>();
  events.forEach((e) => { if (e.toStatus) visited.add(e.toStatus); if (e.fromStatus && e.toStatus && e.outcome !== 'IGNORED') used.add(`${e.fromStatus}>${e.toStatus}`); });
  const W = 120, H = 40;
  return (
    <svg viewBox="0 0 540 200" className="w-full" role="img" aria-label={`Machine à états du paiement, état actuel ${PAYMENT_STATUS_LABEL[current]}`}>
      <defs><marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="#64748b" /></marker></defs>
      {EDGES.map(([a, b]) => {
        const [ax, ay] = POS[a], [bx, by] = POS[b];
        const x1 = ax + (bx > ax ? W : bx < ax ? 0 : W / 2), y1 = ay + (by > ay ? H : by < ay ? 0 : H / 2);
        const x2 = bx + (bx > ax ? 0 : bx < ax ? W : W / 2), y2 = by + (by > ay ? 0 : by < ay ? H : H / 2);
        const on = used.has(`${a}>${b}`);
        return <line key={`${a}${b}`} x1={x1} y1={y1} x2={x2} y2={y2} stroke={on ? '#1d4ed8' : '#cbd5e1'} strokeWidth={on ? 2.5 : 1.5} markerEnd="url(#arr)" strokeDasharray={a === 'EXPIRED' ? '5 4' : undefined} />;
      })}
      {STATES.map((s) => {
        const [x, y] = POS[s];
        return (
          <g key={s} opacity={visited.has(s) ? 1 : 0.45}>
            <rect x={x} y={y} width={W} height={H} rx={10} fill={FILL[s]} stroke={s === current ? '#1d4ed8' : '#94a3b8'} strokeWidth={s === current ? 3 : 1} />
            <text x={x + W / 2} y={y + 25} textAnchor="middle" fontSize="13" fontWeight={s === current ? 700 : 500} fill="#0f172a">{PAYMENT_STATUS_LABEL[s]}</text>
          </g>
        );
      })}
    </svg>
  );
}

export function PaymentDetail() {
  const { id } = useParams();
  const toast = useToast();
  const r = useApi(() => get<Detail>(`/payments/${id}`), [id], { refreshMs: 5000 });
  const [checking, setChecking] = useState(false);
  const p = r.data;

  const check = async () => {
    setChecking(true);
    try {
      const s = await get<{ status: PaymentStatus }>(`/payments/${id}/status`);
      toast.info(`Statut vérifié auprès du fournisseur : ${PAYMENT_STATUS_LABEL[s.status]}`);
      await r.reload();
    } catch (e) { toast.error(e); } finally { setChecking(false); }
  };

  if (r.loading && !p) return <LoadingBlock />;
  if (!p) return <ErrorBlock message={r.error ?? 'Paiement introuvable'} onRetry={r.reload} />;

  return (
    <>
      <Link to="/paiements" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-brand-700"><ArrowLeft className="h-4 w-4" />Retour aux paiements</Link>
      <PageHeader title={p.reference} subtitle={`${p.subscriber?.firstName ?? ''} ${p.subscriber?.lastName ?? ''} (${p.subscriber?.number ?? ''}) — facture ${p.invoice?.reference ?? ''}`}
        actions={<><StatusBadge kind="payment" value={p.status} />
          {(p.status === 'PENDING' || p.status === 'EXPIRED' || p.status === 'CREATED') && <button className="btn-secondary" onClick={check} disabled={checking}><RefreshCw className={`h-4 w-4 ${checking ? 'animate-spin' : ''}`} />Vérifier le statut</button>}</>} />

      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Informations" className="lg:col-span-1">
          <dl className="space-y-3 text-sm">
            {[['Montant', <b key="m">{fcfa(p.amount)}</b>], ['Opérateur', OPERATOR_LABEL[p.operator]], ['Téléphone', p.phone], ['Canal', p.source], ['Créé le', dateTimeFmt(p.createdAt)], ['Confirmé le', dateTimeFmt(p.confirmedAt)],
              ['Motif d’échec', p.failureReason ?? '—']].map(([k, v]) => <div key={String(k)} className="flex justify-between gap-3"><dt className="text-slate-500">{k}</dt><dd className="text-right">{v}</dd></div>)}
            <div className="flex justify-between gap-3"><dt className="text-slate-500">Clé d’idempotence</dt><dd className="flex items-center gap-1 text-right"><Mono>{p.idempotencyKey}</Mono><CopyButton text={p.idempotencyKey} /></dd></div>
            <div className="flex justify-between gap-3"><dt className="text-slate-500">Transaction fournisseur</dt><dd className="text-right"><Mono>{p.providerTxId ?? '—'}</Mono></dd></div>
          </dl>
          <p className="mt-4 flex items-start gap-2 rounded-lg bg-water-50 p-3 text-xs text-water-800"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />Une seule transaction active ou réussie par facture (contrainte UNIQUE en base). Un SUCCESS ne revient jamais en arrière.</p>
        </Card>

        <Card title="Machine à états" className="lg:col-span-2"><StateMachine events={p.events} current={p.status} /></Card>

        <Card title={`Historique des événements (${p.events.length})`} className="lg:col-span-2" padded={false}>
          <DataTable rows={p.events} columns={[
            { key: 'd', header: 'Date', render: (e: PaymentEvent) => dateTimeFmt(e.createdAt) },
            { key: 't', header: 'Événement', render: (e: PaymentEvent) => <span className="font-mono text-xs">{e.type}</span> },
            { key: 'tr', header: 'Transition', render: (e: PaymentEvent) => (e.fromStatus || e.toStatus ? `${e.fromStatus ? PAYMENT_STATUS_LABEL[e.fromStatus] : '·'} → ${e.toStatus ? PAYMENT_STATUS_LABEL[e.toStatus] : '·'}` : '—') },
            { key: 'o', header: 'Résultat', render: (e: PaymentEvent) => <span className={e.outcome === 'APPLIED' ? 'text-water-700' : 'text-slate-500'}>{e.outcome}</span> },
            { key: 's', header: 'Source', render: (e: PaymentEvent) => e.source },
          ]} />
        </Card>

        <Card title="SMS et fournisseur" className="lg:col-span-1">
          <h4 className="label">SMS liés</h4>
          {p.sms.length === 0 ? <p className="mb-4 text-sm text-slate-500">Aucun SMS.</p> : <ul className="mb-4 space-y-2">{p.sms.map((s) => <li key={s.id} className="rounded-lg border border-slate-200 p-2.5 text-xs"><div className="mb-1 flex justify-between"><StatusBadge kind="sms" value={s.status} /><span className="text-slate-400">{s.type}</span></div><p className="text-slate-700">{s.content}</p></li>)}</ul>}
          <h4 className="label">Transaction fournisseur</h4>
          {p.providerTx ? <div className="space-y-1 text-sm"><Mono>{p.providerTx.txId}</Mono><div className="flex items-center gap-2"><StatusBadge kind="provider" value={p.providerTx.status} /><span className="text-xs text-slate-500">{p.providerTx.webhookCount} webhook(s) envoyé(s)</span></div></div> : <p className="text-sm text-slate-500">Aucune (jamais atteint le fournisseur).</p>}
        </Card>
      </div>
    </>
  );
}
