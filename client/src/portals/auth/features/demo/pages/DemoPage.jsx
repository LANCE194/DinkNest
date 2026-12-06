import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../../../../../shared/lib/api';
import { useApi } from '../../../../../shared/hooks/useApi';
import { useSession } from '../../../../../shared/hooks/useSession';
import Card from '../../../../../shared/components/Card';
import Button from '../../../../../shared/components/Button';
import Skeleton from '../../../../../shared/components/Skeleton';

const HOME = { admin: '/admin', staff: '/staff', coach_referee: '/referee', player: '/app' };
const ABOUT = {
  admin: 'Run the club: dashboard, bookings, payments, courts and rates, members, reports, and the Site Designer.',
  staff: 'The front desk: today\'s check-ins, walk-ins, the payment queue and court status.',
  coach_referee: 'Coaches and referees: today\'s matches, score entry and assigned players.',
  player: 'A member\'s view: book a court, see your schedule, events, tournaments and membership.',
};

/** Visitor demo: open a read-only demo account for each role. The server refuses every change these accounts try to make. */
export default function DemoPage() {
  const status = useApi('/api/demo', null, { pollMs: 600000 });
  const { signIn } = useSession(); const nav = useNavigate();
  const [busy, setBusy] = useState(''); const [err, setErr] = useState('');
  const open = async role => {
    setBusy(role); setErr('');
    try { const r = await api.post('/api/auth/demo', { role }); await signIn(r); nav(HOME[r.user.role] || '/', { replace: true }); }
    catch (e) { setErr(e.message); setBusy(''); }
  };
  return <Card className="auth-card max-w-3xl w-full space-y-4">
    <div><h1>Try DinkNest</h1><p className="muted mt-1">Open a demo account to see what each person sees. It is filled with sample courts, players and bookings.</p></div>
    {status.loading ? <Skeleton lines={4} /> : !status.data?.enabled
      ? <div className="space-y-2"><p>The demo is not turned on for this website.</p><Link to="/">Back to the home page</Link></div>
      : <>
        <div className="demo-grid">{status.data.accounts.map(a => <div key={a.role} className="demo-card">
          <h2>{a.label}</h2><p className="text-sm muted flex-1">{ABOUT[a.role]}</p>
          <Button onClick={() => open(a.role)} disabled={!!busy} aria-busy={busy === a.role}>{busy === a.role ? 'Opening...' : 'Open this demo'}</Button>
        </div>)}</div>
        {err && <p role="alert" className="text-alert">{err}</p>}
        <p className="text-sm muted">Demo accounts can look around freely, but nothing they change is saved. Each browser tab can open a different demo.</p>
      </>}
  </Card>;
}
