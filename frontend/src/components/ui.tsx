import { ReactNode, useEffect, useState } from 'react';
import clsx from 'clsx';
import { AlertTriangle, Check, ChevronLeft, ChevronRight, Copy, Inbox, Loader2, RefreshCw, Search, X } from 'lucide-react';
import {
  DISCREPANCY_LABEL, INVOICE_STATUS_LABEL, LEAK_STATUS_LABEL, OPERATOR_LABEL, PAYMENT_STATUS_LABEL, RESOLUTION_LABEL, SEVERITY_LABEL, SUBSCRIBER_STATUS_LABEL,
} from '../lib/format';

/* ------------------------------------------------------------------ Badges */
type Tone = 'green' | 'red' | 'amber' | 'blue' | 'slate' | 'purple' | 'orange';
const TONES: Record<Tone, string> = {
  green: 'bg-water-50 text-water-700 ring-water-200',
  red: 'bg-rose-50 text-rose-700 ring-rose-200',
  amber: 'bg-amber-50 text-amber-800 ring-amber-200',
  blue: 'bg-brand-50 text-brand-700 ring-brand-200',
  slate: 'bg-slate-100 text-slate-700 ring-slate-200',
  purple: 'bg-violet-50 text-violet-700 ring-violet-200',
  orange: 'bg-orange-50 text-orange-700 ring-orange-200',
};
export function Badge({ tone = 'slate', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={clsx('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset', TONES[tone])}>{children}</span>;
}

const KINDS: Record<string, { labels: Record<string, string>; tones: Record<string, Tone> }> = {
  payment: { labels: PAYMENT_STATUS_LABEL, tones: { CREATED: 'slate', PENDING: 'amber', SUCCESS: 'green', FAILED: 'red', EXPIRED: 'orange' } },
  invoice: { labels: INVOICE_STATUS_LABEL, tones: { PENDING: 'amber', PAID: 'green', OVERDUE: 'red', CANCELLED: 'slate' } },
  leak: { labels: LEAK_STATUS_LABEL, tones: { NEW: 'blue', IN_PROGRESS: 'amber', RESOLVED: 'green', REJECTED: 'slate' } },
  severity: { labels: SEVERITY_LABEL, tones: { LOW: 'slate', MEDIUM: 'amber', HIGH: 'orange', CRITICAL: 'red' } },
  resolution: { labels: RESOLUTION_LABEL, tones: { OPEN: 'red', IN_REVIEW: 'amber', RESOLVED: 'green', IGNORED: 'slate' } },
  subscriber: { labels: SUBSCRIBER_STATUS_LABEL, tones: { ACTIVE: 'green', SUSPENDED: 'amber', CLOSED: 'slate' } },
  sms: { labels: { SENT: 'Envoyé', QUEUED: 'En file', FAILED: 'Échec' }, tones: { SENT: 'green', QUEUED: 'amber', FAILED: 'red' } },
  operator: { labels: OPERATOR_LABEL, tones: { ORANGE_MONEY: 'orange', WAVE: 'blue', FREE_MONEY: 'purple' } },
  discrepancy: { labels: DISCREPANCY_LABEL, tones: {} },
  result: { labels: { SUCCESS: 'Succès', FAILURE: 'Échec' }, tones: { SUCCESS: 'green', FAILURE: 'red' } },
  provider: { labels: { PENDING: 'En attente', SUCCESS: 'Réussie', FAILED: 'Échouée' }, tones: { PENDING: 'amber', SUCCESS: 'green', FAILED: 'red' } },
};
export function StatusBadge({ kind, value }: { kind: keyof typeof KINDS; value: string }) {
  const k = KINDS[kind];
  return <Badge tone={k.tones[value] ?? 'slate'}>{k.labels[value] ?? value}</Badge>;
}

/* ------------------------------------------------------------------ Mise en page */
export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ title, actions, children, className, padded = true }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; padded?: boolean }) {
  return (
    <section className={clsx('card', className)}>
      {(title || actions) && (
        <header className="flex items-center justify-between gap-2 border-b border-slate-100 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-slate-800">{title}</h2>
          {actions}
        </header>
      )}
      <div className={clsx(padded && 'p-5')}>{children}</div>
    </section>
  );
}

export function StatCard({ icon, label, value, hint, tone = 'blue' }: { icon: ReactNode; label: string; value: ReactNode; hint?: ReactNode; tone?: 'blue' | 'green' | 'amber' | 'red' | 'slate' }) {
  const bg = { blue: 'bg-brand-50 text-brand-700', green: 'bg-water-50 text-water-700', amber: 'bg-amber-50 text-amber-700', red: 'bg-rose-50 text-rose-700', slate: 'bg-slate-100 text-slate-600' }[tone];
  return (
    <div className="card flex items-start gap-4 p-5">
      <div className={clsx('flex h-11 w-11 shrink-0 items-center justify-center rounded-xl', bg)}>{icon}</div>
      <div className="min-w-0">
        <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
        <p className="mt-1 break-words text-2xl font-semibold leading-tight tabular-nums text-slate-900">{value}</p>
        {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ États */
export function Spinner({ className }: { className?: string }) { return <Loader2 className={clsx('h-4 w-4 animate-spin', className)} aria-label="Chargement" />; }

export function LoadingBlock({ label = 'Chargement…' }: { label?: string }) {
  return <div className="flex items-center justify-center gap-2 py-16 text-sm text-slate-500"><Spinner className="h-5 w-5 text-brand-600" />{label}</div>;
}

export function EmptyState({ title, text, icon, action }: { title: string; text?: string; icon?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-14 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-400">{icon ?? <Inbox className="h-6 w-6" />}</div>
      <p className="text-sm font-medium text-slate-700">{title}</p>
      {text && <p className="max-w-sm text-sm text-slate-500">{text}</p>}
      {action}
    </div>
  );
}

export function ErrorBlock({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
      <AlertTriangle className="h-8 w-8 text-rose-500" />
      <p className="text-sm text-slate-700">{message}</p>
      {onRetry && <button className="btn-secondary" onClick={onRetry}><RefreshCw className="h-4 w-4" />Réessayer</button>}
    </div>
  );
}

/* ------------------------------------------------------------------ Formulaires */
export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-slate-400">{hint}</span>}
    </label>
  );
}

export function SearchInput({ value, onChange, placeholder = 'Rechercher…' }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <div className="relative w-full sm:w-72">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
      <input className="input pl-9" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
    </div>
  );
}

export function Select({ value, onChange, options, placeholder, className }: { value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; placeholder?: string; className?: string }) {
  return (
    <select className={clsx('input w-auto min-w-[9rem]', className)} value={value} onChange={(e) => onChange(e.target.value)} aria-label={placeholder}>
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}

/* ------------------------------------------------------------------ Modal */
export function Modal({ open, onClose, title, children, footer, size = 'md' }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode; size?: 'md' | 'lg' | 'xl' }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()} role="dialog" aria-modal="true" aria-label={title}>
      <div className={clsx('flex max-h-[92vh] w-full flex-col rounded-t-2xl bg-white shadow-xl sm:rounded-2xl', size === 'md' && 'sm:max-w-lg', size === 'lg' && 'sm:max-w-2xl', size === 'xl' && 'sm:max-w-4xl')}>
        <header className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <h3 className="text-base font-semibold text-slate-900">{title}</h3>
          <button onClick={onClose} aria-label="Fermer" className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"><X className="h-5 w-5" /></button>
        </header>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
        {footer && <footer className="flex flex-wrap justify-end gap-2 border-t border-slate-100 px-5 py-3">{footer}</footer>}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ Tableau + pagination */
export interface Column<T> { key: string; header: string; render: (row: T) => ReactNode; className?: string; hideOnMobile?: boolean }

export function DataTable<T extends { id: string }>({ columns, rows, onRowClick, loading, empty }: { columns: Column<T>[]; rows: T[] | undefined; onRowClick?: (r: T) => void; loading?: boolean; empty?: ReactNode }) {
  if (loading && !rows) return <LoadingBlock />;
  if (!rows || rows.length === 0) return <>{empty ?? <EmptyState title="Aucun résultat" text="Modifiez vos filtres ou votre recherche." />}</>;
  return (
    <div className={clsx('overflow-x-auto', loading && 'opacity-60 transition-opacity')}>
      <table className="min-w-full divide-y divide-slate-100">
        <thead>
          <tr>{columns.map((c) => <th key={c.key} className={clsx('th', c.hideOnMobile && 'hidden md:table-cell', c.className)}>{c.header}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((r) => (
            <tr key={r.id} className={clsx(onRowClick && 'cursor-pointer hover:bg-slate-50')} onClick={() => onRowClick?.(r)} tabIndex={onRowClick ? 0 : undefined} onKeyDown={(e) => e.key === 'Enter' && onRowClick?.(r)}>
              {columns.map((c) => <td key={c.key} className={clsx('td', c.hideOnMobile && 'hidden md:table-cell', c.className)}>{c.render(r)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Pagination({ page, pageSize, total, onChange }: { page: number; pageSize: number; total: number; onChange: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total === 0) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 text-sm text-slate-500">
      <span>{from}–{to} sur {total}</span>
      <div className="flex items-center gap-1">
        <button className="btn-secondary px-2 py-1.5" disabled={page <= 1} onClick={() => onChange(page - 1)} aria-label="Page précédente"><ChevronLeft className="h-4 w-4" /></button>
        <span className="px-2 tabular-nums">{page} / {pages}</span>
        <button className="btn-secondary px-2 py-1.5" disabled={page >= pages} onClick={() => onChange(page + 1)} aria-label="Page suivante"><ChevronRight className="h-4 w-4" /></button>
      </div>
    </div>
  );
}

export function CopyButton({ text, label }: { text: string; label?: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-brand-700" onClick={(e) => { e.stopPropagation(); void navigator.clipboard?.writeText(text); setOk(true); setTimeout(() => setOk(false), 1500); }} title="Copier">
      {ok ? <Check className="h-3.5 w-3.5 text-water-600" /> : <Copy className="h-3.5 w-3.5" />}{label}
    </button>
  );
}

export const Mono = ({ children }: { children: ReactNode }) => <span className="font-mono text-xs text-slate-700">{children}</span>;
