import { FormEvent, useState } from 'react';
import { Plus } from 'lucide-react';
import { Badge, Card, Column, DataTable, ErrorBlock, Field, Modal, PageHeader, Pagination, SearchInput, Select, StatusBadge } from '../components/ui';
import { useToast } from '../contexts/ToastContext';
import { useApi } from '../hooks/useApi';
import { usePaged } from '../hooks/usePaged';
import { get, patch, post } from '../services/api';
import { ROLE_LABEL, dateTimeFmt, fcfa } from '../lib/format';
import type { AuditLog as Audit, Sms } from '../services/types';

export function SmsLog() {
  const [status, setStatus] = useState('');
  const [type, setType] = useState('');
  const list = usePaged<Sms>('/sms', { status, type }, { refreshMs: 10000 });
  const [sel, setSel] = useState<Sms | null>(null);
  const cols: Column<Sms>[] = [
    { key: 'd', header: 'Date', render: (s) => dateTimeFmt(s.createdAt), hideOnMobile: true },
    { key: 't', header: 'Destinataire', render: (s) => <span className="font-mono text-xs">{s.to}</span> },
    { key: 'ty', header: 'Type', render: (s) => (s.type === 'RECEIPT' ? 'Reçu' : s.type === 'FAILURE' ? 'Échec' : 'Info') },
    { key: 'c', header: 'Message', render: (s) => <span className="line-clamp-1 max-w-md">{s.content}</span>, hideOnMobile: true },
    { key: 'p', header: 'Paiement', render: (s) => (s.payment ? <span className="font-mono text-xs">{s.payment.reference}</span> : '—'), hideOnMobile: true },
    { key: 's', header: 'Statut', render: (s) => <StatusBadge kind="sms" value={s.status} /> },
  ];
  return (
    <>
      <PageHeader title="Journal des SMS" subtitle="SMS simulés : stockés en base, un seul reçu par paiement réussi" />
      <Card padded={false} title={<div className="flex flex-wrap items-center gap-2"><SearchInput value={list.search} onChange={list.setSearch} placeholder="Numéro, contenu…" />
        <Select value={status} onChange={setStatus} placeholder="Tous les statuts" options={[{ value: 'QUEUED', label: 'En file' }, { value: 'SENT', label: 'Envoyé' }, { value: 'FAILED', label: 'Échec' }]} />
        <Select value={type} onChange={setType} placeholder="Tous les types" options={[{ value: 'RECEIPT', label: 'Reçu' }, { value: 'FAILURE', label: 'Échec de paiement' }, { value: 'INFO', label: 'Information' }]} /></div>}>
        {list.error ? <ErrorBlock message={list.error} onRetry={list.reload} /> : <>
          <DataTable columns={cols} rows={list.data?.data} loading={list.loading} onRowClick={setSel} />
          {list.data && <Pagination page={list.page} pageSize={list.pageSize} total={list.data.total} onChange={list.setPage} />}</>}
      </Card>
      <Modal open={!!sel} onClose={() => setSel(null)} title="SMS" footer={<button className="btn-primary" onClick={() => setSel(null)}>Fermer</button>}>
        {sel && <div className="space-y-3 text-sm">
          <p className="rounded-2xl rounded-tl-sm bg-slate-100 p-3 text-slate-800">{sel.content}</p>
          <p className="text-xs text-slate-500">À {sel.to} · {sel.language} · envoyé le {dateTimeFmt(sel.sentAt)} {sel.payment && `· ${sel.payment.reference} (${fcfa(sel.payment.amount)})`}</p>
        </div>}
      </Modal>
    </>
  );
}

export function AuditLog() {
  const [result, setResult] = useState('');
  const list = usePaged<Audit>('/audit-logs', { result }, { pageSize: 20 });
  const cols: Column<Audit>[] = [
    { key: 'd', header: 'Date', render: (a) => dateTimeFmt(a.createdAt) },
    { key: 'u', header: 'Utilisateur', render: (a) => a.userEmail ?? 'système' },
    { key: 'a', header: 'Action', render: (a) => <span className="font-mono text-xs">{a.action}</span> },
    { key: 'e', header: 'Objet', render: (a) => a.entity ?? '—', hideOnMobile: true },
    { key: 'ip', header: 'IP', render: (a) => a.ip ?? '—', hideOnMobile: true },
    { key: 'r', header: 'Résultat', render: (a) => <Badge tone={a.result === 'SUCCESS' ? 'green' : 'red'}>{a.result === 'SUCCESS' ? 'Succès' : 'Échec'}</Badge> },
  ];
  return (
    <>
      <PageHeader title="Journal d'audit" subtitle="Toute action sensible est tracée : connexions, écritures, simulations" />
      <Card padded={false} title={<div className="flex flex-wrap items-center gap-2"><SearchInput value={list.search} onChange={list.setSearch} placeholder="Action, utilisateur…" />
        <Select value={result} onChange={setResult} placeholder="Tous les résultats" options={[{ value: 'SUCCESS', label: 'Succès' }, { value: 'FAILURE', label: 'Échec' }]} /></div>}>
        {list.error ? <ErrorBlock message={list.error} onRetry={list.reload} /> : <>
          <DataTable columns={cols} rows={list.data?.data} loading={list.loading} />
          {list.data && <Pagination page={list.page} pageSize={list.pageSize} total={list.data.total} onChange={list.setPage} />}</>}
      </Card>
    </>
  );
}

// L'API renvoie le rôle sous forme d'objet ({ name, label }), pas de chaîne.
interface U { id: string; email: string; name: string; role: { name: string; label: string }; active: boolean; lastLoginAt?: string | null }

export function Users() {
  const toast = useToast();
  const list = useApi(() => get<U[] | { data: U[] }>('/users'), []);
  const rows = Array.isArray(list.data) ? list.data : list.data?.data;
  const [form, setForm] = useState<{ email: string; name: string; password: string; role: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const create = async (e: FormEvent) => {
    e.preventDefault();
    if (!form) return;
    setBusy(true);
    try { await post('/users', form); toast.success('Utilisateur créé'); setForm(null); void list.reload(); } catch (err) { toast.error(err); } finally { setBusy(false); }
  };
  const update = async (id: string, body: Record<string, unknown>) => {
    try { await patch(`/users/${id}`, body); toast.success('Utilisateur mis à jour'); void list.reload(); } catch (err) { toast.error(err); }
  };
  const set = (k: string) => (e: { target: { value: string } }) => setForm((f) => (f ? { ...f, [k]: e.target.value } : f));

  const cols: Column<U>[] = [
    { key: 'n', header: 'Nom', render: (u) => u.name },
    { key: 'e', header: 'E-mail', render: (u) => u.email },
    { key: 'r', header: 'Rôle', render: (u) => <select className="input w-auto py-1" value={u.role.name} onChange={(e) => update(u.id, { role: e.target.value })} aria-label={`Rôle de ${u.name}`}>{Object.entries(ROLE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select> },
    { key: 'l', header: 'Dernière connexion', render: (u) => dateTimeFmt(u.lastLoginAt), hideOnMobile: true },
    { key: 'a', header: 'Compte', render: (u) => <button className={u.active ? 'btn-secondary px-2.5 py-1' : 'btn-success px-2.5 py-1'} onClick={() => update(u.id, { active: !u.active })}>{u.active ? 'Désactiver' : 'Réactiver'}</button> },
  ];
  return (
    <>
      <PageHeader title="Utilisateurs" subtitle="Comptes du back-office et rôles (Administrateur, Superviseur, Agent)"
        actions={<button className="btn-primary" onClick={() => setForm({ email: '', name: '', password: '', role: 'AGENT' })}><Plus className="h-4 w-4" />Nouvel utilisateur</button>} />
      <Card padded={false}>{list.error ? <ErrorBlock message={list.error} onRetry={list.reload} /> : <DataTable columns={cols} rows={rows} loading={list.loading} />}</Card>
      <Modal open={!!form} onClose={() => setForm(null)} title="Nouvel utilisateur" footer={<><button className="btn-secondary" onClick={() => setForm(null)}>Annuler</button><button className="btn-primary" form="user-form" disabled={busy}>Créer</button></>}>
        {form && <form id="user-form" onSubmit={create} className="grid gap-4">
          <Field label="Nom complet"><input className="input" required minLength={2} value={form.name} onChange={set('name')} /></Field>
          <Field label="E-mail"><input className="input" type="email" required value={form.email} onChange={set('email')} /></Field>
          <Field label="Mot de passe" hint="10 caractères minimum"><input className="input" type="password" required minLength={10} autoComplete="new-password" value={form.password} onChange={set('password')} /></Field>
          <Field label="Rôle"><select className="input" value={form.role} onChange={set('role')}>{Object.entries(ROLE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
        </form>}
      </Modal>
    </>
  );
}
