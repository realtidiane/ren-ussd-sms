const nf = new Intl.NumberFormat('fr-FR');
/** 15000 -> "15 000 FCFA" (entiers uniquement). */
export const fcfa = (n: number | null | undefined) => (n == null ? '—' : `${nf.format(Math.trunc(n)).replace(/ | /g, ' ')} FCFA`);
export const num = (n: number | null | undefined) => (n == null ? '—' : nf.format(n).replace(/ | /g, ' '));

export const dateFmt = (d?: string | null) => (d ? new Date(d).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '—');
export const dateTimeFmt = (d?: string | null) =>
  d ? new Date(d).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '—';
export const shortDay = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' });

export const OPERATOR_LABEL: Record<string, string> = { ORANGE_MONEY: 'Orange Money', WAVE: 'Wave', FREE_MONEY: 'Free Money' };
export const PAYMENT_STATUS_LABEL: Record<string, string> = { CREATED: 'Créé', PENDING: 'En attente', SUCCESS: 'Réussi', FAILED: 'Échoué', EXPIRED: 'Expiré' };
export const INVOICE_STATUS_LABEL: Record<string, string> = { PENDING: 'En attente', PAID: 'Payée', OVERDUE: 'En retard', CANCELLED: 'Annulée' };
export const LEAK_STATUS_LABEL: Record<string, string> = { NEW: 'Nouveau', IN_PROGRESS: 'En cours', RESOLVED: 'Résolu', REJECTED: 'Rejeté' };
export const LEAK_TYPE_LABEL: Record<string, string> = { CONDUITE: 'Fuite sur conduite', COMPTEUR: 'Compteur', BORNE: 'Borne-fontaine', AUTRE: 'Autre' };
export const DISCREPANCY_LABEL: Record<string, string> = {
  MISSING_AT_PROVIDER: 'Absent chez le fournisseur', MISSING_AT_REN: 'Absent chez REN', AMOUNT_MISMATCH: 'Montants différents',
  REFERENCE_MISMATCH: 'Références différentes', STATUS_MISMATCH: 'Statuts incohérents', STALE_PENDING: 'En attente trop longtemps', DUPLICATE_TRANSACTION: 'Transaction dupliquée',
};
export const SEVERITY_LABEL: Record<string, string> = { LOW: 'Faible', MEDIUM: 'Moyenne', HIGH: 'Élevée', CRITICAL: 'Critique' };
export const RESOLUTION_LABEL: Record<string, string> = { OPEN: 'Ouvert', IN_REVIEW: 'En cours', RESOLVED: 'Résolu', IGNORED: 'Ignoré' };
export const ROLE_LABEL: Record<string, string> = { ADMIN: 'Administrateur', SUPERVISOR: 'Superviseur', AGENT: 'Agent' };
export const SUBSCRIBER_STATUS_LABEL: Record<string, string> = { ACTIVE: 'Actif', SUSPENDED: 'Suspendu', CLOSED: 'Résilié' };
