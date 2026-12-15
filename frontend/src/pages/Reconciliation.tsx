import { useState } from 'react';
import { Play } from 'lucide-react';
import { Badge, Card, Column, DataTable, ErrorBlock, Field, Modal, PageHeader, Pagination, Select, StatCard, StatusBadge } from '../components/ui';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { usePaged } from '../hooks/usePaged';
import { post, put } from '../services/api';
import { DISCREPANCY_LABEL, RESOLUTION_LABEL, SEVERITY_LABEL, dateFmt, dateTimeFmt, fcfa } from '../lib/format';
import type { Discrepancy, Run } from '../services/types';

export default function Reconciliation() {
  const { can } = useAuth();
  const toast = useToast();
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [running, setRunning] = useState(false);
  const [filters, setFilters] = useState({ status: '', type: '', severity: '', runId: '' });
  const runs = usePaged<Run>('/reconciliation', {}, { pageSize: 5 });
  const disc = usePaged<Discrepancy>('/reconciliation/discrepancies', filters);
  const [target, setTarget] = useState<Discrepancy | null>(null);
  const [status, setStatus] = useState('RESOLVED');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const run = async () => {
    setRunning(true);
    try {
      const r = await post<Run>('/reconciliation/run', { date });
      toast.success(`Rapprochement terminé : ${r.anomalyCount} écart(s) sur ${r.comparedCount} élément(s)`);
      void runs.reload(); void disc.reload();
    } catch (e) { toast.error(e); } finally { setRunning(false); }
  };
  const resolve = async () => {
    if (!target) return;
    setBusy(true);
    try { await put(`/reconciliation/discrepancies/${target.id}`, { status, note: note || undefined }); toast.success('Écart mis à jour'); setTarget(null); setNote(''); void disc.reload(); }
    catch (e) { toast.error(e); } finally { setBusy(false); }
  };
  const f = (k: keyof typeof filters) => (v: string) => setFilters((s) => ({ ...s, [k]: v }));
  const last = runs.data?.data[0];

  const runCols: Column<Run>[] = [
    { key: 'd', header: 'Journée', render: (r) => dateFmt(r.date) },
    { key: 'st', header: 'Lancé le', render: (r) => dateTimeFmt(r.startedAt), hideOnMobile: true },
    { key: 'tr', header: 'Déclenchement', render: (r) => (r.trigger === 'SCHEDULED' ? 'Automatique' : `Manuel${r.triggeredBy ? ` (${r.triggeredBy})` : ''}`), hideOnMobile: true },
    { key: 'ren', header: 'REN', render: (r) => r.renCount },
    { key: 'pr', header: 'Fournisseur', render: (r) => r.providerCount },
    { key: 'a', header: 'Écarts', render: (r) => (r.anomalyCount ? <Badge tone="red">{r.anomalyCount}</Badge> : <Badge tone="green">0</Badge>) },
    { key: 'v', header: '', render: (r) => <button className="btn-ghost px-2 py-1 text-brand-700" onClick={() => setFilters((s) => ({ ...s, runId: s.runId === r.id ? '' : r.id }))}>{filters.runId === r.id ? 'Tout afficher' : 'Voir les écarts'}</button> },
  ];
  const cols: Column<Discrepancy>[] = [
    { key: 't', header: 'Type', render: (d) => <b className="font-medium text-slate-800">{DISCREPANCY_LABEL[d.type] ?? d.type}</b> },
    { key: 'r', header: 'Référence', render: (d) => <span className="font-mono text-xs">{d.reference}</span> },
    { key: 'a', header: 'REN / Fournisseur', render: (d) => <span className="tabular-nums">{fcfa(d.renAmount)} / {fcfa(d.providerAmount)}</span>, hideOnMobile: true },
    { key: 'dt', header: 'Date', render: (d) => dateFmt(d.date), hideOnMobile: true },
    { key: 'sv', header: 'Gravité', render: (d) => <StatusBadge kind="severity" value={d.severity} /> },
    { key: 'st', header: 'Statut', render: (d) => <StatusBadge kind="resolution" value={d.status} /> },
    ...(can('reconciliation:resolve') ? [{ key: 'x', header: '', render: (d: Discrepancy) => <button className="btn-secondary px-2.5 py-1" onClick={(e) => { e.stopPropagation(); setTarget(d); setStatus(d.status === 'OPEN' ? 'RESOLVED' : d.status); setNote(d.resolutionNote ?? ''); }}>Traiter</button> }] : []),
  ];

  return (
    <>
      <PageHeader title="Rapprochement journalier" subtitle="Comparaison des transactions REN avec le relevé du fournisseur Mobile Money (automatique chaque jour à 23 h 55)"
        actions={can('reconciliation:run') && <><input type="date" className="input w-auto" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Date du rapprochement" />
          <button className="btn-primary" onClick={run} disabled={running}><Play className="h-4 w-4" />{running ? 'Rapprochement…' : 'Lancer le rapprochement'}</button></>} />

      {last && <div className="mb-6 grid gap-4 sm:grid-cols-4">
        <StatCard icon={<Play className="h-5 w-5" />} label="Dernier rapprochement" value={dateFmt(last.date)} tone="slate" />
        <StatCard icon={<Play className="h-5 w-5" />} label="Transactions REN" value={last.renCount} />
        <StatCard icon={<Play className="h-5 w-5" />} label="Transactions fournisseur" value={last.providerCount} />
        <StatCard icon={<Play className="h-5 w-5" />} label="Écarts détectés" value={last.anomalyCount} tone={last.anomalyCount ? 'red' : 'green'} />
      </div>}

      <Card title="Historique" padded={false} className="mb-6">
        {runs.error ? <ErrorBlock message={runs.error} onRetry={runs.reload} /> : <>
          <DataTable columns={runCols} rows={runs.data?.data} loading={runs.loading} />
          {runs.data && <Pagination page={runs.page} pageSize={runs.pageSize} total={runs.data.total} onChange={runs.setPage} />}</>}
      </Card>

      <Card padded={false} title={<div className="flex flex-wrap items-center gap-2"><span>Écarts</span>
        <Select value={filters.status} onChange={f('status')} placeholder="Tous les statuts" options={Object.entries(RESOLUTION_LABEL).map(([value, label]) => ({ value, label }))} />
        <Select value={filters.type} onChange={f('type')} placeholder="Tous les types" options={Object.entries(DISCREPANCY_LABEL).map(([value, label]) => ({ value, label }))} />
        <Select value={filters.severity} onChange={f('severity')} placeholder="Toutes les gravités" options={Object.entries(SEVERITY_LABEL).map(([value, label]) => ({ value, label }))} /></div>}>
        {disc.error ? <ErrorBlock message={disc.error} onRetry={disc.reload} /> : <>
          <DataTable columns={cols} rows={disc.data?.data} loading={disc.loading} onRowClick={(d) => can('reconciliation:resolve') && setTarget(d)} />
          {disc.data && <Pagination page={disc.page} pageSize={disc.pageSize} total={disc.data.total} onChange={disc.setPage} />}</>}
      </Card>

      <Modal open={!!target} onClose={() => setTarget(null)} title="Traiter l’écart" footer={<><button className="btn-secondary" onClick={() => setTarget(null)}>Annuler</button><button className="btn-primary" onClick={resolve} disabled={busy}>Enregistrer</button></>}>
        {target && <div className="space-y-4">
          <div className="rounded-lg bg-slate-50 p-3 text-sm"><b>{DISCREPANCY_LABEL[target.type] ?? target.type}</b> — <span className="font-mono text-xs">{target.reference}</span>{target.note && <p className="mt-1 text-slate-600">{target.note}</p>}</div>
          <Field label="Nouveau statut"><select className="input" value={status} onChange={(e) => setStatus(e.target.value)}><option value="IN_REVIEW">En cours d’analyse</option><option value="RESOLVED">Résolu</option><option value="IGNORED">Ignoré</option></select></Field>
          <Field label="Commentaire"><textarea className="input min-h-24" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Action menée, justification…" /></Field>
          {target.resolvedBy && <p className="text-xs text-slate-500">Dernier traitement : {target.resolvedBy} le {dateTimeFmt(target.resolvedAt)}</p>}
        </div>}
      </Modal>
    </>
  );
}
