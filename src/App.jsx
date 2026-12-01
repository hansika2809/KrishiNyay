import { useEffect, useMemo, useState } from 'react';
import { initDb, one } from './db.js';
import { loadModel } from './model.js';
import { useSession, signOut, fmtFarmerId, fmtOfficerId } from './session.js';
import Landing from './views/Landing.jsx';
import GovtView from './views/GovtView.jsx';
import BankView from './views/BankView.jsx';
import FarmerView, { RegisterView } from './views/FarmerView.jsx';
import DataView from './views/DataView.jsx';

const ROUTES = ['', 'farmer', 'bank', 'govt', 'register', 'data'];
const ROLE_LABEL = { farmer: 'Farmer', bank: 'Bank officer', govt: 'Government' };

function useRoute() {
  const read = () => {
    const r = window.location.hash.replace(/^#\/?/, '');
    return ROUTES.includes(r) ? r : '';
  };
  const [route, setRoute] = useState(read);
  useEffect(() => {
    const h = () => setRoute(read());
    window.addEventListener('hashchange', h);
    return () => window.removeEventListener('hashchange', h);
  }, []);
  return route;
}
const go = (r) => { window.location.hash = '/' + r; };

function WhoAmI({ session }) {
  const who = useMemo(() => {
    if (!session) return null;
    if (session.role === 'farmer') {
      const f = one('SELECT full_name FROM farmer WHERE farmer_id = :i', { ':i': session.id });
      return f && { name: f.full_name, id: fmtFarmerId(session.id) };
    }
    if (session.role === 'bank') {
      const o = one(`SELECT o.officer_name, b.short_name, br.branch_name FROM officer o JOIN branch br ON br.branch_id = o.branch_id
          JOIN bank b ON b.bank_id = br.bank_id WHERE o.officer_id = :i`, { ':i': session.id });
      return o && { name: `${o.officer_name} · ${o.short_name} ${o.branch_name}`, id: fmtOfficerId(session.id) };
    }
    const g = one('SELECT official_name FROM govt_official WHERE official_id = :i', { ':i': session.id });
    return g && { name: g.official_name, id: session.id };
  }, [session]);
  if (!who) return null;
  return (
    <div className="whoami">
      <div className="whoami-text">
        <small>{ROLE_LABEL[session.role]} · {who.id}</small>
        <b>{who.name}</b>
      </div>
      <button className="btn sm whoami-out" onClick={() => { signOut(); go(''); }}>Sign out</button>
    </div>
  );
}

export default function App() {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const route = useRoute();
  const session = useSession();

  useEffect(() => {
    Promise.all([initDb(), loadModel()]).then(() => setReady(true)).catch((e) => setError(String(e)));
  }, []);
  useEffect(() => { window.scrollTo(0, 0); }, [route]);

  // A portal needs the matching sign-in; otherwise show the sign-in page.
  const needs = ['farmer', 'bank', 'govt'].includes(route);
  const allowed = !needs || (session && session.role === route);
  useEffect(() => {
    if (ready && needs && !allowed) go('');
    if (ready && route === '' && session) go(session.role);
  }, [ready, needs, allowed, route, session]);

  return (
    <div className="app">
      <header className="topbar">
        <button className="brand brand-btn" onClick={() => go(session ? session.role : '')}>
          <img src="/favicon.svg" alt="" width="34" height="34" />
          <div>
            <div className="brand-name">KrishiNyay</div>
            <div className="brand-sub">Fair farm credit · Uttar Pradesh</div>
          </div>
        </button>
        {ready && <WhoAmI session={session} />}
        {ready && !session && route !== '' && <button className="btn sm whoami-out" onClick={() => go('')}>Sign in</button>}
      </header>
      <main className="main">
        {error && <div className="callout bad">Could not start the database: {error}</div>}
        {!ready && !error && <div className="loading"><div className="spinner" />Loading database &amp; Random Forest model…</div>}
        {ready && route === '' && !session && <Landing />}
        {ready && allowed && route === 'farmer' && <FarmerView farmerId={session.id} />}
        {ready && allowed && route === 'bank' && <BankView officerId={session.id} />}
        {ready && allowed && route === 'govt' && <GovtView officialId={session.id} />}
        {ready && route === 'register' && <RegisterView />}
        {ready && route === 'data' && <DataView />}
      </main>
      <footer className="foot">
        KrishiNyay · Random Forest risk model · All farmer, officer and bank-decision records are synthetic demonstration data.
      </footer>
    </div>
  );
}
