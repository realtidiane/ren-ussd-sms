import { FormEvent, useState } from 'react';
import { Plus } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Card, Column, DataTable, ErrorBlock, Field, LoadingBlock, Modal, PageHeader, Pagination, SearchInput, Select, StatusBadge } from '../components/ui';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { useApi } from '../hooks/useApi';
import { usePaged } from '../hooks/usePaged';
import { get, post, put } from '../services/api';
import { dateFmt, fcfa } from '../lib/format';
import type { Invoice, Payment, Subscriber } from '../services/types';

type Detail = Subscriber & { invoices: Invoice[]; payments: Payment[]; leakReports: { id: string; reference: string; type: string; status: string; createdAt: string }[] };
const EMPTY = { number: '', firstName: '', lastName: '', phone: '', address: '', neighborhood: '', language: 'FR', status: 'ACTIVE' };

export default function Subscribers() {
  const { can } = useAuth();
  const toast = useToast();
  const [status, setStatus] = useState('');
  const list = usePaged<Subscriber>('/subscribers', { status });
  const [selected, setSelected] = useState<string | null>(null);
  const [form, setForm] = useState<(typeof EMPTY & { id?: string }) | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!form) return;
    setBusy(true);
    try {
      const { id, number, status: st, ...rest } = form;
      if (id) await put(`/subscribers/${id}`, { ...rest, status: st });
      else await post('/subscribers', { ...rest, ...(number ? { number } : {}) });
      toast.success(id ? 'Abonné mis à jour' : 'Abonné créé');
      setForm(null); void list.reload();
      if (id && selected) setSelected(null);
    } catch (err) { toast.error(err); } finally { setBusy(false); }
  };
  const set = (k: string) => (e: { target: { value: string } }) => setForm((f) => (f ? { ...f, [k]: e.target.value } : f));

  const cols: Column<Subscriber>[] = [
    { key: 'n', header: 'N° abonné', render: (s) => <span className="font-mono text-xs font-semibold text-brand-800">{s.number}</span> },
    { key: 'name', header: 'Nom', render: (s) => `${s.firstName} ${s.lastName}` },
    { key: 'ph', header: 'Téléphone', render: (s) => s.phone, hideOnMobile: true },
    { key: 'q', header: 'Quartier', render: (s) => s.neighborhood, hideOnMobile: true },
    { key: 'u', header: 'Impayés', render: (s) => (s.unpaidCount ? <span className="font-medium text-rose-700">{s.unpaidCount} · {fcfa(s.unpaidAmount)}</span> : <span className="text-slate-400">—</span>) },
    { key: 's', header: 'Statut', render: (s) => <StatusBadge kind="subscriber" value={s.status} /> },
  ];

  return (
    <>
      <PageHeader title="Abonnés" subtitle="Clients de la Régie des Eaux de Ndayane"
        actions={can('subscribers:write') && <button className="btn-primary" onClick={() => setForm({ ...EMPTY })}><Plus className="h-4 w-4" />Nouvel abonné</button>} />
      <Card padded={false}
        title={<div className="flex flex-wrap items-center gap-2"><SearchInput value={list.search} onChange={list.setSearch} placeholder="Nom, n° abonné, téléphone…" />
          <Select value={status} onChange={setStatus} placeholder="Tous les statuts" options={[{ value: 'ACTIVE', label: 'Actif' }, { value: 'SUSPENDED', label: 'Suspendu' }, { value: 'CLOSED', label: 'Résilié' }]} /></div>}>
        {list.error ? <ErrorBlock message={list.error} onRetry={list.reload} /> : (
          <>
            <DataTable columns={cols} rows={list.data?.data} loading={list.loading} onRowClick={(s) => setSelected(s.id)} />
            {list.data && <Pagination page={list.page} pageSize={list.pageSize} total={list.data.total} onChange={list.setPage} />}
          </>
        )}
      </Card>

      {selected && <SubscriberDetail id={selected} onClose={() => setSelected(null)} canEdit={can('subscribers:write')}
        onEdit={(s) => { setSelected(null); setForm({ id: s.id, number: s.number, firstName: s.firstName, lastName: s.lastName, phone: s.phone, address: s.address, neighborhood: s.neighborhood, language: s.language, status: s.status }); }} />}

      <Modal open={!!form} onClose={() => setForm(null)} title={form?.id ? 'Modifier l’abonné' : 'Nouvel abonné'}
        footer={<><button className="btn-secondary" onClick={() => setForm(null)}>Annuler</button><button className="btn-primary" form="sub-form" disabled={busy}>Enregistrer</button></>}>
        {form && (
          <form id="sub-form" onSubmit={save} className="grid gap-4 sm:grid-cols-2">
            {!form.id && <Field label="N° abonné" hint="Laisser vide pour générer (REN0xx)"><input className="input" value={form.number} onChange={set('number')} placeholder="REN021" /></Field>}
            <Field label="Prénom"><input className="input" required value={form.firstName} onChange={set('firstName')} /></Field>
            <Field label="Nom"><input className="input" required value={form.lastName} onChange={set('lastName')} /></Field>
            <Field label="Téléphone"><input className="input" required value={form.phone} onChange={set('phone')} placeholder="77 123 45 67" /></Field>
            <Field label="Quartier"><input className="input" required minLength={2} value={form.neighborhood} onChange={set('neighborhood')} /></Field>
            <Field label="Adresse"><input className="input" required minLength={2} value={form.address} onChange={set('address')} /></Field>
            <Field label="Langue USSD"><select className="input" value={form.language} onChange={set('language')}><option value="FR">Français</option><option value="WO">Wolof</option></select></Field>
            {form.id && <Field label="Statut"><select className="input" value={form.status} onChange={set('status')}><option value="ACTIVE">Actif</option><option value="SUSPENDED">Suspendu</option><option value="CLOSED">Résilié</option></select></Field>}
          </form>
        )}
      </Modal>
    </>
  );
}

function SubscriberDetail({ id, onClose, canEdit, onEdit }: { id: string; onClose: () => void; canEdit: boolean; onEdit: (s: Detail) => void }) {
  const r = useApi(() => get<Detail>(`/subscribers/${id}`), [id]);
  const s = r.data;
  return (
    <Modal open onClose={onClose} title={s ? `${s.number} — ${s.firstName} ${s.lastName}` : 'Abonné'} size="xl"
      footer={<>{canEdit && s && <button className="btn-secondary" onClick={() => onEdit(s)}>Modifier</button>}<button className="btn-primary" onClick={onClose}>Fermer</button></>}>
      {r.loading ? <LoadingBlock /> : r.error || !s ? <ErrorBlock message={r.error ?? 'Introuvable'} /> : (
        <div className="space-y-5">
          <dl className="grid gap-3 text-sm sm:grid-cols-3">
            <div><dt className="label">Téléphone</dt><dd>{s.phone}</dd></div>
            <div><dt className="label">Quartier</dt><dd>{s.neighborhood}</dd></div>
            <div><dt className="label">Adresse</dt><dd>{s.address}</dd></div>
          </dl>
          <section>
            <h4 className="mb-2 text-sm font-semibold text-slate-800">Factures</h4>
            <DataTable rows={s.invoices} columns={[
              { key: 'r', header: 'Référence', render: (i: Invoice) => <span className="font-mono text-xs">{i.reference}</span> },
              { key: 'p', header: 'Période', render: (i: Invoice) => i.period },
              { key: 'a', header: 'Montant', render: (i: Invoice) => fcfa(i.amount) },
              { key: 'd', header: 'Échéance', render: (i: Invoice) => dateFmt(i.dueDate) },
              { key: 's', header: 'Statut', render: (i: Invoice) => <StatusBadge kind="invoice" value={i.status} /> },
            ]} />
          </section>
          <section>
            <h4 className="mb-2 text-sm font-semibold text-slate-800">Paiements récents</h4>
            <DataTable rows={s.payments} empty={<p className="py-4 text-sm text-slate-500">Aucun paiement.</p>} columns={[
              { key: 'r', header: 'Référence', render: (p: Payment) => <Link className="font-mono text-xs text-brand-700 hover:underline" to={`/paiements/${p.id}`}>{p.reference}</Link> },
              { key: 'a', header: 'Montant', render: (p: Payment) => fcfa(p.amount) },
              { key: 'o', header: 'Opérateur', render: (p: Payment) => <StatusBadge kind="operator" value={p.operator} /> },
              { key: 's', header: 'Statut', render: (p: Payment) => <StatusBadge kind="payment" value={p.status} /> },
            ]} />
          </section>
        </div>
      )}
    </Modal>
  );
}
