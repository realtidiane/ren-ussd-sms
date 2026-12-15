import { FormEvent, useState } from 'react';
import { Ban, Plus } from 'lucide-react';
import { Card, Column, DataTable, ErrorBlock, Field, Modal, PageHeader, Pagination, SearchInput, Select, StatusBadge } from '../components/ui';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { usePaged } from '../hooks/usePaged';
import { patch, post } from '../services/api';
import { dateFmt, fcfa } from '../lib/format';
import type { Invoice } from '../services/types';

const period0 = () => new Date().toISOString().slice(0, 7);
const due0 = () => new Date(Date.now() + 15 * 864e5).toISOString().slice(0, 10);

export default function Invoices() {
  const { can } = useAuth();
  const toast = useToast();
  const [status, setStatus] = useState('');
  const [period, setPeriod] = useState('');
  const list = usePaged<Invoice>('/invoices', { status, period });
  const [form, setForm] = useState<{ subscriberNumber: string; period: string; amount: string; dueDate: string } | null>(null);
  const [cancel, setCancel] = useState<Invoice | null>(null);
  const [busy, setBusy] = useState(false);

  const create = async (e: FormEvent) => {
    e.preventDefault();
    if (!form) return;
    setBusy(true);
    try {
      await post('/invoices', { ...form, amount: Number(form.amount), subscriberNumber: form.subscriberNumber.trim().toUpperCase(), dueDate: new Date(form.dueDate).toISOString() });
      toast.success('Facture émise'); setForm(null); void list.reload();
    } catch (err) { toast.error(err); } finally { setBusy(false); }
  };
  const doCancel = async () => {
    if (!cancel) return;
    setBusy(true);
    try { await patch(`/invoices/${cancel.id}/cancel`); toast.success('Facture annulée'); setCancel(null); void list.reload(); }
    catch (err) { toast.error(err); } finally { setBusy(false); }
  };

  const cols: Column<Invoice>[] = [
    { key: 'r', header: 'Référence', render: (i) => <span className="font-mono text-xs font-semibold text-brand-800">{i.reference}</span> },
    { key: 'a', header: 'Abonné', render: (i) => (i.subscriber ? `${i.subscriber.number} — ${i.subscriber.firstName} ${i.subscriber.lastName}` : '—') },
    { key: 'p', header: 'Période', render: (i) => i.period },
    { key: 'm', header: 'Montant', render: (i) => <b className="tabular-nums">{fcfa(i.amount)}</b> },
    { key: 'd', header: 'Échéance', render: (i) => dateFmt(i.dueDate), hideOnMobile: true },
    { key: 's', header: 'Statut', render: (i) => <StatusBadge kind="invoice" value={i.status} /> },
    ...(can('subscribers:write') ? [{ key: 'x', header: '', render: (i: Invoice) => (i.status === 'PENDING' || i.status === 'OVERDUE')
      ? <button className="btn-ghost px-2 py-1 text-rose-700" onClick={() => setCancel(i)} title="Annuler la facture"><Ban className="h-4 w-4" />Annuler</button> : null }] : []),
  ];
  const set = (k: string) => (e: { target: { value: string } }) => setForm((f) => (f ? { ...f, [k]: e.target.value } : f));

  return (
    <>
      <PageHeader title="Factures" subtitle="Montants en FCFA, entiers uniquement"
        actions={can('subscribers:write') && <button className="btn-primary" onClick={() => setForm({ subscriberNumber: '', period: period0(), amount: '', dueDate: due0() })}><Plus className="h-4 w-4" />Émettre une facture</button>} />
      <Card padded={false} title={<div className="flex flex-wrap items-center gap-2"><SearchInput value={list.search} onChange={list.setSearch} placeholder="Référence ou abonné…" />
        <Select value={status} onChange={setStatus} placeholder="Tous les statuts" options={[{ value: 'PENDING', label: 'En attente' }, { value: 'PAID', label: 'Payée' }, { value: 'OVERDUE', label: 'En retard' }, { value: 'CANCELLED', label: 'Annulée' }]} />
        <input type="month" className="input w-auto" value={period} onChange={(e) => setPeriod(e.target.value)} aria-label="Période" /></div>}>
        {list.error ? <ErrorBlock message={list.error} onRetry={list.reload} /> : (
          <>
            <DataTable columns={cols} rows={list.data?.data} loading={list.loading} />
            {list.data && <Pagination page={list.page} pageSize={list.pageSize} total={list.data.total} onChange={list.setPage} />}
          </>
        )}
      </Card>

      <Modal open={!!form} onClose={() => setForm(null)} title="Émettre une facture"
        footer={<><button className="btn-secondary" onClick={() => setForm(null)}>Annuler</button><button className="btn-primary" form="inv-form" disabled={busy}>Émettre</button></>}>
        {form && (
          <form id="inv-form" onSubmit={create} className="grid gap-4 sm:grid-cols-2">
            <Field label="N° abonné"><input className="input" required value={form.subscriberNumber} onChange={set('subscriberNumber')} placeholder="REN001" /></Field>
            <Field label="Période"><input className="input" type="month" required value={form.period} onChange={set('period')} /></Field>
            <Field label="Montant (FCFA)"><input className="input" type="number" required min={100} step={1} value={form.amount} onChange={set('amount')} /></Field>
            <Field label="Échéance"><input className="input" type="date" required value={form.dueDate} onChange={set('dueDate')} /></Field>
          </form>
        )}
      </Modal>
      <Modal open={!!cancel} onClose={() => setCancel(null)} title="Annuler la facture"
        footer={<><button className="btn-secondary" onClick={() => setCancel(null)}>Retour</button><button className="btn-danger" onClick={doCancel} disabled={busy}>Annuler la facture</button></>}>
        <p className="text-sm text-slate-600">La facture <b>{cancel?.reference}</b> ({fcfa(cancel?.amount)}) ne pourra plus être payée. Cette action est tracée dans le journal d'audit.</p>
      </Modal>
    </>
  );
}
