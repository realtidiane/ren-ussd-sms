import { ReactNode, useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import clsx from 'clsx';
import {
  Activity, Droplets, FileText, FlaskConical, LayoutDashboard, LogOut, Menu, MessageSquare, Scale, ScrollText, Smartphone, UserCog, Users, Wallet, X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { ROLE_LABEL } from '../lib/format';

interface Item { to: string; label: string; icon: ReactNode; perm: string }
const NAV: { title: string; items: Item[] }[] = [
  { title: 'Pilotage', items: [
    { to: '/', label: 'Tableau de bord', icon: <LayoutDashboard className="h-4 w-4" />, perm: 'dashboard:read' },
  ] },
  { title: 'Gestion', items: [
    { to: '/abonnes', label: 'Abonnés', icon: <Users className="h-4 w-4" />, perm: 'subscribers:read' },
    { to: '/factures', label: 'Factures', icon: <FileText className="h-4 w-4" />, perm: 'invoices:read' },
    { to: '/paiements', label: 'Paiements', icon: <Wallet className="h-4 w-4" />, perm: 'payments:read' },
    { to: '/rapprochement', label: 'Rapprochement', icon: <Scale className="h-4 w-4" />, perm: 'reconciliation:read' },
    { to: '/fuites', label: 'Signalements de fuites', icon: <Droplets className="h-4 w-4" />, perm: 'leaks:read' },
    { to: '/sms', label: 'Journal des SMS', icon: <MessageSquare className="h-4 w-4" />, perm: 'sms:read' },
  ] },
  { title: 'Simulation', items: [
    { to: '/ussd', label: 'Simulateur USSD', icon: <Smartphone className="h-4 w-4" />, perm: 'ussd:use' },
    { to: '/simulation', label: 'Centre de simulation', icon: <FlaskConical className="h-4 w-4" />, perm: 'simulator:use' },
  ] },
  { title: 'Administration', items: [
    { to: '/audit', label: "Journal d'audit", icon: <ScrollText className="h-4 w-4" />, perm: 'audit:read' },
    { to: '/utilisateurs', label: 'Utilisateurs', icon: <UserCog className="h-4 w-4" />, perm: 'users:manage' },
  ] },
];

export default function AppLayout() {
  const { user, logout, can } = useAuth();
  const [open, setOpen] = useState(false);

  const sidebar = (
    <nav className="flex h-full flex-col bg-brand-900 text-brand-100" aria-label="Navigation principale">
      <div className="flex items-center gap-3 px-5 py-5">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10"><Droplets className="h-6 w-6 text-water-300" /></div>
        <div>
          <p className="text-sm font-semibold leading-tight text-white">REN Administration</p>
          <p className="text-xs text-brand-200">Régie des Eaux de Ndayane</p>
        </div>
      </div>
      <div className="flex-1 space-y-5 overflow-y-auto px-3 pb-4">
        {NAV.map((g) => {
          const items = g.items.filter((i) => can(i.perm));
          if (!items.length) return null;
          return (
            <div key={g.title}>
              <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-brand-300">{g.title}</p>
              {items.map((i) => (
                <NavLink key={i.to} to={i.to} end={i.to === '/'} onClick={() => setOpen(false)}
                  className={({ isActive }) => clsx('flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition', isActive ? 'bg-white/15 font-medium text-white' : 'text-brand-100 hover:bg-white/10')}>
                  {i.icon}{i.label}
                </NavLink>
              ))}
            </div>
          );
        })}
      </div>
      <div className="border-t border-white/10 p-4">
        <div className="mb-3 flex items-center gap-2 text-xs text-brand-200"><Activity className="h-3.5 w-3.5 text-water-300" />Paiements simulés — aucun flux réel</div>
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-white">{user?.name}</p>
            <p className="truncate text-xs text-brand-200">{user ? ROLE_LABEL[user.role] : ''}</p>
          </div>
          <button onClick={() => void logout()} className="rounded-lg p-2 text-brand-100 hover:bg-white/10" title="Se déconnecter" aria-label="Se déconnecter"><LogOut className="h-4 w-4" /></button>
        </div>
      </div>
    </nav>
  );

  return (
    <div className="flex min-h-screen bg-surface">
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 lg:block">{sidebar}</aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true">
          <div className="absolute inset-0 bg-slate-900/50" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 max-w-[85vw]">{sidebar}</aside>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-slate-200 bg-white px-4 py-3 lg:hidden">
          <button onClick={() => setOpen((o) => !o)} aria-label="Menu" className="rounded-lg p-2 text-slate-600 hover:bg-slate-100">{open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}</button>
          <span className="text-sm font-semibold text-brand-900">REN Administration</span>
        </header>
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8"><Outlet /></main>
      </div>
    </div>
  );
}
