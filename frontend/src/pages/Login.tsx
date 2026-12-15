import { FormEvent, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { Droplets, Loader2 } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { errMsg } from '../services/api';

export default function Login() {
  const { user, login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (user) return <Navigate to="/" replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError('');
    try { await login(email.trim(), password); } catch (err) { setError(errMsg(err)); } finally { setBusy(false); }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-brand-900 via-brand-800 to-brand-700 p-4">
      <div className="w-full max-w-sm">
        <div className="mb-6 text-center text-white">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-white/10"><Droplets className="h-8 w-8 text-water-300" /></div>
          <h1 className="text-xl font-semibold">REN Administration</h1>
          <p className="mt-1 text-sm text-brand-200">Régie des Eaux de Ndayane — paiement des factures d'eau</p>
        </div>
        <form onSubmit={submit} className="card space-y-4 p-6">
          <div>
            <label className="label" htmlFor="email">Adresse e-mail</label>
            <input id="email" className="input" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="agent@ren.sn" />
          </div>
          <div>
            <label className="label" htmlFor="pw">Mot de passe</label>
            <input id="pw" className="input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
          {error && <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
          <button className="btn-primary w-full" disabled={busy}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}Se connecter</button>
          <p className="text-center text-xs text-slate-400">Environnement de démonstration : comptes créés par le seed (voir README).</p>
        </form>
      </div>
    </div>
  );
}
