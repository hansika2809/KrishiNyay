import { useEffect, useState } from 'react';
import { initDb } from './db.js';
import { loadModel } from './model.js';
import GovtView from './views/GovtView.jsx';
import BankView from './views/BankView.jsx';
import FarmerView from './views/FarmerView.jsx';
import DataView from './views/DataView.jsx';
import OverviewView from './views/OverviewView.jsx';
import ModelView from './views/ModelView.jsx';

const ROLES = [
  { key: 'overview', label: 'Overview', icon: '✦', sub: 'Problem · result' },
  { key: 'farmer', label: 'Farmer', icon: '🌾', sub: 'Apply & track' },
  { key: 'bank', label: 'Bank Officer', icon: '🏦', sub: 'Review queue' },
  { key: 'govt', label: 'Government (UP)', icon: '🏛️', sub: 'Monitor banks' },
  { key: 'model', label: 'Risk Model', icon: '📈', sub: 'Tree → Forest' },
  { key: 'data', label: 'Database', icon: '🗄️', sub: 'Schema · SQL' },
];

function useHashRole() {
  const read = () => (ROLES.some((r) => r.key === window.location.hash.slice(2)) ? window.location.hash.slice(2) : 'overview');
  const [role, setRole] = useState(read);
  useEffect(() => {
    const h = () => setRole(read());
    window.addEventListener('hashchange', h);
    return () => window.removeEventListener('hashchange', h);
  }, []);
  return [role, (r) => { window.location.hash = '/' + r; }];
}

export default function App() {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [role, setRole] = useHashRole();

  useEffect(() => {
    Promise.all([initDb(), loadModel()]).then(() => setReady(true)).catch((e) => setError(String(e)));
  }, []);
  useEffect(() => { window.scrollTo(0, 0); }, [role]);

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <img src="/favicon.svg" alt="" width="34" height="34" />
          <div>
            <div className="brand-name">KrishiNyay</div>
            <div className="brand-sub">Fair farm credit · Uttar Pradesh</div>
          </div>
        </div>
        <nav className="roles">
          {ROLES.map((r) => (
            <button key={r.key} className={`role ${role === r.key ? 'on' : ''}`} onClick={() => setRole(r.key)}>
              <span className="role-icon">{r.icon}</span>
              <span><b>{r.label}</b><small>{r.sub}</small></span>
            </button>
          ))}
        </nav>
      </header>
      <main className="main">
        {error && <div className="callout bad">Could not start the database: {error}</div>}
        {!ready && !error && <div className="loading"><div className="spinner" />Loading database &amp; Random Forest model…</div>}
        {ready && role === 'overview' && <OverviewView />}
        {ready && role === 'model' && <ModelView />}
        {ready && role === 'govt' && <GovtView />}
        {ready && role === 'bank' && <BankView />}
        {ready && role === 'farmer' && <FarmerView />}
        {ready && role === 'data' && <DataView />}
      </main>
      <footer className="foot">
        KrishiNyay · risk model v2 (Random Forest) · All farmer, officer and bank-decision records are synthetic demonstration data.
      </footer>
    </div>
  );
}
