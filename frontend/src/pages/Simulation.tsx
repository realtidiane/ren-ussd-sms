import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Play, RotateCcw, Zap } from 'lucide-react';
import { Badge, Card, Column, DataTable, ErrorBlock, Field, LoadingBlock, PageHeader, StatusBadge } from '../components/ui';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { useApi } from '../hooks/useApi';
import { get, post } from '../services/api';
import { OPERATOR_LABEL, dateTimeFmt, fcfa } from '../lib/format';
import type { ProviderTx, SimConfig } from '../services/types';

const PRESET_INFO: Record<string, string> = {
  NORMAL: 'Fournisseur nominal : succès + webhook',
  SUCCESS: 'Paiement accepté',
  FAILURE: 'Paiement refusé (solde insuffisant)',
  TIMEOUT: 'Le fournisseur ne répond pas (timeout)',
  UNAVAILABLE: 'Fournisseur indisponible (HTTP 503)',
  SLOW: 'Réponses lentes',
  WEBHOOK_DUPLICATE: 'Le webhook est envoyé plusieurs fois',
  WEBHOOK_DELAYED: 'Le webhook arrive en retard',
  WEBHOOK_BEFORE_RESPONSE: 'Le webhook arrive avant la réponse initiale',
  WEBHOOK_LOST: 'Aucun webhook (à récupérer par vérification)',
};
interface SimResult { idempotencyKey: string; requests: number; distinctPayments: number; results: { ok: boolean; replayed?: boolean; payment?: { id: string; reference: string; status: string }; error?: { message?: string } }[] }

export default function Simulation() {
  const { can } = useAuth();
  const toast = useToast();
  const control = can('simulator:control');
  const cfg = useApi(() => get<{ config: SimConfig; presets: string[] }>('/simulator/config'), [], { refreshMs: 5000 });
  const txs = useApi(() => get<ProviderTx[]>('/simulator/transactions'), [], { refreshMs: 4000 });
  const [form, setForm] = useState({ subscriberNumber: 'REN001', operator: 'ORANGE_MONEY', scenario: '', repeat: 1 });
  const [result, setResult] = useState<SimResult | null>(null);
  const [busy, setBusy] = useState(false);

  const wrap = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true);
    try { await fn(); if (ok) toast.success(ok); await cfg.reload(); await txs.reload(); } catch (e) { toast.error(e); } finally { setBusy(false); }
  };
  const preset = (p: string) => wrap(() => post('/simulator/failure-mode', { preset: p }), `Mode « ${p} » activé`);
  const reset = () => wrap(() => post('/simulator/failure-mode', { reset: true }), 'Fournisseur réinitialisé');
  const patchCfg = (patch: Partial<SimConfig>) => wrap(() => post('/simulator/failure-mode', patch));
  const pay = () => wrap(async () => {
    const r = await post<SimResult>('/simulator/payment', { subscriberNumber: form.subscriberNumber.trim(), operator: form.operator, repeat: form.repeat, ...(form.scenario ? { scenario: form.scenario } : {}) });
    setResult(r);
  });
  const action = (txId: string, a: 'CONFIRM' | 'REJECT' | 'REPLAY') => wrap(() => post('/simulator/webhook', { txId, action: a, times: a === 'REPLAY' ? 3 : undefined }), a === 'REPLAY' ? 'Webhook rejoué 3 fois' : a === 'CONFIRM' ? 'Transaction confirmée' : 'Transaction rejetée');

  const c = cfg.data?.config;
  const cols: Column<ProviderTx & { id: string }>[] = [
    { key: 'tx', header: 'Transaction', render: (t) => <span className="font-mono text-xs">{t.txId}</span> },
    { key: 'ref', header: 'Réf. REN', render: (t) => <Link className="font-mono text-xs text-brand-700 hover:underline" to={`/paiements/${t.merchantRef}`}>{t.merchantRef}</Link> },
    { key: 'a', header: 'Montant', render: (t) => fcfa(t.amount) },
    { key: 'o', header: 'Opérateur', render: (t) => OPERATOR_LABEL[t.operator], hideOnMobile: true },
    { key: 'st', header: 'Statut', render: (t) => <StatusBadge kind="provider" value={t.status} /> },
    { key: 'w', header: 'Webhooks', render: (t) => t.webhookCount, hideOnMobile: true },
    ...(control ? [{ key: 'x', header: 'Actions', render: (t: ProviderTx) => (
      <div className="flex gap-1">
        {t.status === 'PENDING' && <><button className="btn-success px-2 py-1 text-xs" onClick={() => action(t.txId, 'CONFIRM')} disabled={busy}>Confirmer</button><button className="btn-danger px-2 py-1 text-xs" onClick={() => action(t.txId, 'REJECT')} disabled={busy}>Rejeter</button></>}
        {t.status !== 'PENDING' && <button className="btn-secondary px-2 py-1 text-xs" onClick={() => action(t.txId, 'REPLAY')} disabled={busy}>Rejouer webhook ×3</button>}
      </div>) }] : []),
  ];

  return (
    <>
      <PageHeader title="Centre de simulation" subtitle="Pilotage du fournisseur Mobile Money simulé : pannes, délais, webhooks dupliqués ou en retard"
        actions={control && <button className="btn-secondary" onClick={reset} disabled={busy}><RotateCcw className="h-4 w-4" />Tout réinitialiser</button>} />
      {!control && <p className="mb-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">Votre rôle permet de consulter la simulation, pas de la modifier.</p>}

      <div className="grid gap-6 xl:grid-cols-2">
        <Card title="Comportement actuel du fournisseur">
          {cfg.error ? <ErrorBlock message={cfg.error} onRetry={cfg.reload} /> : !c ? <LoadingBlock /> : (
            <>
              <div className="mb-4 flex flex-wrap gap-2 text-sm">
                <Badge tone={c.outcome === 'SUCCESS' ? 'green' : 'red'}>Résultat : {c.outcome === 'SUCCESS' ? 'succès' : 'échec'}</Badge>
                <Badge tone={c.api === 'NORMAL' ? 'green' : 'amber'}>API : {c.api}</Badge>
                <Badge tone={c.webhook === 'NORMAL' ? 'green' : 'amber'}>Webhook : {c.webhook}</Badge>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                {cfg.data!.presets.map((p) => (
                  <button key={p} className="rounded-lg border border-slate-200 p-3 text-left text-sm transition hover:border-brand-400 hover:bg-brand-50 disabled:opacity-50" onClick={() => preset(p)} disabled={!control || busy}>
                    <span className="block font-mono text-xs font-semibold text-brand-800">{p}</span><span className="text-slate-600">{PRESET_INFO[p] ?? ''}</span>
                  </button>
                ))}
              </div>
              <div className="mt-5 grid gap-3 sm:grid-cols-3">
                {([['apiDelayMs', 'Délai API (ms)'], ['webhookDelayMs', 'Délai webhook (ms)'], ['settleDelayMs', 'Délai de règlement (ms)']] as const).map(([k, l]) => (
                  <Field key={k} label={l}>
                    <input className="input" type="number" min={0} max={60000} disabled={!control} defaultValue={c[k] ?? ''} key={`${k}${c[k]}`}
                      onBlur={(e) => e.target.value !== '' && Number(e.target.value) !== c[k] && patchCfg({ [k]: Number(e.target.value) })} />
                  </Field>
                ))}
              </div>
            </>
          )}
        </Card>

        <Card title="Déclencher un paiement simulé">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="N° abonné (1re facture à payer)"><input className="input" value={form.subscriberNumber} onChange={(e) => setForm({ ...form, subscriberNumber: e.target.value })} /></Field>
            <Field label="Opérateur"><select className="input" value={form.operator} onChange={(e) => setForm({ ...form, operator: e.target.value })}>{Object.entries(OPERATOR_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
            <Field label="Scénario (60 s)"><select className="input" value={form.scenario} onChange={(e) => setForm({ ...form, scenario: e.target.value })}><option value="">Mode actuel</option>{cfg.data?.presets.map((p) => <option key={p} value={p}>{p}</option>)}</select></Field>
            <Field label="Requêtes identiques en parallèle" hint="Même clé d’idempotence : un seul paiement doit exister."><input className="input" type="number" min={1} max={10} value={form.repeat} onChange={(e) => setForm({ ...form, repeat: Math.min(10, Math.max(1, Number(e.target.value) || 1)) })} /></Field>
          </div>
          <button className="btn-primary mt-4" onClick={pay} disabled={!control || busy}><Play className="h-4 w-4" />Lancer</button>
          {result && (
            <div className="mt-4 rounded-lg border border-slate-200 p-3 text-sm" role="status">
              <p><b>{result.requests}</b> requête(s) envoyée(s) → <b className={result.distinctPayments <= 1 ? 'text-water-700' : 'text-rose-700'}>{result.distinctPayments} paiement(s) distinct(s)</b></p>
              <p className="mt-1 text-xs text-slate-500">Clé : <span className="font-mono">{result.idempotencyKey}</span></p>
              <ul className="mt-2 space-y-1 text-xs">
                {result.results.map((r, i) => <li key={i} className="flex items-center gap-2">{r.ok ? <><Badge tone={r.replayed ? 'blue' : 'green'}>{r.replayed ? 'rejeu' : 'créé'}</Badge><Link className="font-mono text-brand-700 hover:underline" to={`/paiements/${r.payment!.id}`}>{r.payment!.reference}</Link><StatusBadge kind="payment" value={r.payment!.status} /></> : <><Badge tone="red">refusé</Badge>{r.error?.message}</>}</li>)}
              </ul>
            </div>
          )}
        </Card>
      </div>

      <Card title={<span className="flex items-center gap-2"><Zap className="h-4 w-4 text-amber-500" />Transactions du fournisseur (25 dernières)</span>} padded={false} className="mt-6">
        {txs.error ? <ErrorBlock message={txs.error} onRetry={txs.reload} /> : <DataTable columns={cols} rows={txs.data?.map((t) => ({ ...t, id: t.txId }))} loading={txs.loading}
          empty={<p className="py-10 text-center text-sm text-slate-500">Aucune transaction. Lancez un paiement.</p>} />}
        {txs.data && <p className="border-t border-slate-100 px-4 py-2 text-xs text-slate-400">Dernière actualisation : {dateTimeFmt(new Date().toISOString())}</p>}
      </Card>
    </>
  );
}
