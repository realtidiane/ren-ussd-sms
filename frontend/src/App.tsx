import { ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './contexts/AuthContext';
import AppLayout from './layouts/AppLayout';
import { LoadingBlock } from './components/ui';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Subscribers from './pages/Subscribers';
import Invoices from './pages/Invoices';
import { Payments, PaymentDetail } from './pages/Payments';
import Reconciliation from './pages/Reconciliation';
import Leaks from './pages/Leaks';
import UssdSimulator from './pages/UssdSimulator';
import Simulation from './pages/Simulation';
import { SmsLog, AuditLog, Users } from './pages/Admin';

function Guard({ perm, children }: { perm: string; children: ReactNode }) {
  const { can } = useAuth();
  return can(perm) ? <>{children}</> : <div className="card p-10 text-center text-sm text-slate-500">Vous n'avez pas la permission d'accéder à cette page.</div>;
}

export default function App() {
  const { user, loading } = useAuth();
  if (loading) return <LoadingBlock label="Chargement de la session…" />;
  return (
    <Routes>
      <Route path="/connexion" element={<Login />} />
      {user ? (
        <Route element={<AppLayout />}>
          <Route index element={<Guard perm="dashboard:read"><Dashboard /></Guard>} />
          <Route path="abonnes" element={<Guard perm="subscribers:read"><Subscribers /></Guard>} />
          <Route path="factures" element={<Guard perm="invoices:read"><Invoices /></Guard>} />
          <Route path="paiements" element={<Guard perm="payments:read"><Payments /></Guard>} />
          <Route path="paiements/:id" element={<Guard perm="payments:read"><PaymentDetail /></Guard>} />
          <Route path="rapprochement" element={<Guard perm="reconciliation:read"><Reconciliation /></Guard>} />
          <Route path="fuites" element={<Guard perm="leaks:read"><Leaks /></Guard>} />
          <Route path="sms" element={<Guard perm="sms:read"><SmsLog /></Guard>} />
          <Route path="ussd" element={<Guard perm="ussd:use"><UssdSimulator /></Guard>} />
          <Route path="simulation" element={<Guard perm="simulator:use"><Simulation /></Guard>} />
          <Route path="audit" element={<Guard perm="audit:read"><AuditLog /></Guard>} />
          <Route path="utilisateurs" element={<Guard perm="users:manage"><Users /></Guard>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      ) : (
        <Route path="*" element={<Navigate to="/connexion" replace />} />
      )}
    </Routes>
  );
}
