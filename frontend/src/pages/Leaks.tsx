import { FormEvent, useState } from 'react';
import { Plus } from 'lucide-react';
import { Card, Column, DataTable, ErrorBlock, Field, Modal, PageHeader, Pagination, SearchInput, Select, StatusBadge } from '../components/ui';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { usePaged } from '../hooks/usePaged';
import { post, put } from '../services/api';
import { LEAK_STATUS_LABEL, LEAK_TYPE_LABEL, dateTimeFmt } from '../lib/format';
import type { Leak } from '../services/types';

const NEW = { subscriberNumber: '', type: 'CONDUITE', location: '', description: '', phone: '' };

export default function Leaks() {
  const { can } = useAuth();
  const toast = useToast();
  const [status, setStatus] = useState('');
  const list = usePaged<Leak>('/leak-reports', { status });
  const [sel, setSel] = useState<Leak | null>(null);
  const [upd, setUpd] = useState({ status: 'NEW', comment: '' });
  const [form, setForm] = useState<typeof NEW | null>(null);
  const [busy, setBusy] = useState(false);
  const writable = can('leaks:write');

  const open = (l: Leak) => { setSel(l); setUpd({ status: l.status, comment: l.comment ?? '' }); };
  const save = async () => {
    if (!sel) return;
    setBusy(true);
    try { await put(`/leak-reports/${sel.id}`, { status: upd.status, comment: upd.comment || undefined }); toast.success('Signalement mis à jour'); setSel(null); void list.reload(); }
    catch (e) { toast.error(e); } finally { setBusy(false); }
  };
  const create = async (e: FormEvent) => {
    e.preventDefault();
    if (!form) return;
    setBusy(true);
    try {
      const r = await post<Leak>('/leak-reports', { ...form, subscriberNumber: form.subscriberNumber.trim().toUpperCase(), phone: form.phone || undefined });
      toast.success(`Signalement ${r.reference} enregistré`); setForm(null); void list.reload();
    } catch (err) { toast.error(err); } finally { setBusy(false); }
  };
  const set = (k: string) => (e: { target: { value: string } }) => setForm((f) => (f ? { ...f, [k]: e.target.value } : f));

  const cols: Column<Leak>[] = [
    { key: 'r', header: 'Référence', render: (l) => <span className="font-mono text-xs font-semibold text-brand-800">{l.reference}</span> },
    { key: 'a', header: 'Abonné', render: (l) => `${l.subscriberNumber}${l.subscriber ? ` — ${l.subscriber.lastName}` : ''}` },
    { key: 't', header: 'Type', render: (l) => LEAK_TYPE_LABEL[l.type] ?? l.type, hideOnMobile: true },
    { key: 'l', header: 'Localisation', render: (l) => l.location, hideOnMobile: true },
    { key: 'd', header: 'Date', render: (l) => dateTimeFmt(l.createdAt), hideOnMobile: true },
    { key: 's', header: 'Statut', render: (l) => <StatusBadge kind="leak" value={l.status} /> },
  ];

  return (
    <>
      <PageHeader title="Signalements de fuites" subtitle="Reçus par USSD (option 4) ou saisis au guichet"
        actions={writable && <button className="btn-primary" onClick={() => setForm({ ...NEW })}><Plus className="h-4 w-4" />Nouveau signalement</button>} />
      <Card padded={false} title={<div className="flex flex-wrap items-center gap-2"><SearchInput value={list.search} onChange={list.setSearch} placeholder="Référence, abonné, lieu…" />
        <Select value={status} onChange={setStatus} placeholder="Tous les statuts" options={Object.entries(LEAK_STATUS_LABEL).map(([value, label]) => ({ value, label }))} /></div>}>
        {list.error ? <ErrorBlock message={list.error} onRetry={list.reload} /> : <>
          <DataTable columns={cols} rows={list.data?.data} loading={list.loading} onRowClick={open} />
          {list.data && <Pagination page={list.page} pageSize={list.pageSize} total={list.data.total} onChange={list.setPage} />}</>}
      </Card>

      <Modal open={!!sel} onClose={() => setSel(null)} title={sel?.reference ?? ''}
        footer={<><button className="btn-secondary" onClick={() => setSel(null)}>Fermer</button>{writable && <button className="btn-primary" onClick={save} disabled={busy}>Enregistrer</button>}</>}>
        {sel && <div className="space-y-4">
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div><dt className="label">Abonné</dt><dd>{sel.subscriberNumber} {sel.subscriber && `— ${sel.subscriber.firstName} ${sel.subscriber.lastName}`}</dd></div>
            <div><dt className="label">Téléphone</dt><dd>{sel.phone ?? '—'}</dd></div>
            <div><dt className="label">Type</dt><dd>{LEAK_TYPE_LABEL[sel.type] ?? sel.type}</dd></div>
            <div><dt className="label">Localisation</dt><dd>{sel.location}</dd></div>
          </dl>
          <div><dt className="label">Description</dt><p className="text-sm text-slate-700">{sel.description}</p></div>
          <Field label="Statut"><select className="input" disabled={!writable} value={upd.status} onChange={(e) => setUpd((u) => ({ ...u, status: e.target.value }))}>{Object.entries(LEAK_STATUS_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
          <Field label="Commentaire"><textarea className="input min-h-20" disabled={!writable} maxLength={1000} value={upd.comment} onChange={(e) => setUpd((u) => ({ ...u, comment: e.target.value }))} /></Field>
          {sel.handledBy && <p className="text-xs text-slate-500">Dernier traitement par {sel.handledBy}</p>}
        </div>}
      </Modal>

      <Modal open={!!form} onClose={() => setForm(null)} title="Nouveau signalement"
        footer={<><button className="btn-secondary" onClick={() => setForm(null)}>Annuler</button><button className="btn-primary" form="leak-form" disabled={busy}>Enregistrer</button></>}>
        {form && <form id="leak-form" onSubmit={create} className="grid gap-4 sm:grid-cols-2">
          <Field label="N° abonné"><input className="input" required value={form.subscriberNumber} onChange={set('subscriberNumber')} placeholder="REN001" /></Field>
          <Field label="Type"><select className="input" value={form.type} onChange={set('type')}>{Object.entries(LEAK_TYPE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
          <Field label="Localisation"><input className="input" required minLength={3} value={form.location} onChange={set('location')} placeholder="Rue 12, Ndayane" /></Field>
          <Field label="Téléphone (optionnel)"><input className="input" value={form.phone} onChange={set('phone')} /></Field>
          <div className="sm:col-span-2"><Field label="Description"><textarea className="input min-h-20" required minLength={3} maxLength={1000} value={form.description} onChange={set('description')} /></Field></div>
        </form>}
      </Modal>
    </>
  );
}
