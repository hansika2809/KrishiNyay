// First page: choose who you are and sign in with your ID.
import { useMemo, useState } from 'react';
import { query } from '../db.js';
import { signIn, fmtFarmerId, fmtOfficerId } from '../session.js';
import { inr } from '../util.js';

const go = (r) => { window.location.hash = '/' + r; };

function useDemoIds() {
  return useMemo(() => {
    const farmerRoom = query(`SELECT c.farmer_id, c.available FROM v_farmer_credit c
        WHERE (SELECT COUNT(*) FROM loan_application a WHERE a.farmer_id = c.farmer_id) = 2 AND c.available >= 50000
        ORDER BY c.farmer_id LIMIT 1`)[0];
    const farmerFull = query(`SELECT c.farmer_id FROM v_farmer_credit c
        WHERE c.available < 10000 AND (SELECT COUNT(*) FROM loan_application a WHERE a.farmer_id = c.farmer_id) = 2
        ORDER BY c.farmer_id LIMIT 1`)[0];
    const officer = query(`SELECT o.officer_id FROM officer o JOIN v_application a ON a.branch_id = o.branch_id
        WHERE a.status = 'Pending' GROUP BY o.officer_id ORDER BY COUNT(*) DESC, o.officer_id LIMIT 1`)[0];
    return {
      farmer: [
        farmerRoom && { id: fmtFarmerId(farmerRoom.farmer_id), note: `2 loans · ${inr(farmerRoom.available)} limit left` },
        farmerFull && { id: fmtFarmerId(farmerFull.farmer_id), note: 'limit fully used' },
      ].filter(Boolean),
      bank: officer ? [{ id: fmtOfficerId(officer.officer_id), note: 'busiest branch queue' }] : [],
      govt: [{ id: 'UP-AGRI-001', note: 'state-wide' }, { id: 'UP-DAO-01', note: 'Lucknow district only' }],
    };
  }, []);
}

const CARDS = [
  { role: 'farmer', icon: '🌾', title: 'Farmer', placeholder: 'Farmer ID, e.g. F-0153',
    body: 'See your loan applications and their status, or apply for a new loan within your credit limit.' },
  { role: 'bank', icon: '🏦', title: 'Bank officer', placeholder: 'Officer ID, e.g. BO-0012',
    body: 'Work through your branch’s queue, highest-risk first, and record each decision with a reason.' },
  { role: 'govt', icon: '🏛️', title: 'Government official', placeholder: 'Official ID, e.g. UP-AGRI-001',
    body: 'Monitor banks by district: who is approved, who is rejected and why, and which files are overdue.' },
];

function SignInCard({ card, demo }) {
  const [id, setId] = useState('');
  const [err, setErr] = useState('');
  function submit(e) {
    e.preventDefault();
    const msg = signIn(card.role, id);
    setErr(msg);
    if (!msg) go(card.role);
  }
  return (
    <form className="signin-card" onSubmit={submit}>
      <div className="signin-icon">{card.icon}</div>
      <h2>{card.title}</h2>
      <p className="muted">{card.body}</p>
      <label className="field">
        <span>{card.title} ID</span>
        <input value={id} onChange={(e) => { setId(e.target.value); setErr(''); }} placeholder={card.placeholder} autoComplete="off" />
      </label>
      {err && <div className="callout bad">{err}</div>}
      <button className="btn primary block" type="submit">Sign in as {card.title.toLowerCase()} →</button>
      {demo.length > 0 && (
        <div className="demo-ids">
          <span className="muted small">Demo IDs:</span>
          {demo.map((d) => (
            <button type="button" key={d.id} className="chip" onClick={() => { setId(d.id); setErr(''); }} title={d.note}>
              <b>{d.id}</b> · {d.note}
            </button>
          ))}
        </div>
      )}
      {card.role === 'farmer' && (
        <button type="button" className="link small" onClick={() => go('register')}>New farmer? Register and apply →</button>
      )}
    </form>
  );
}

export default function Landing() {
  const demo = useDemoIds();
  return (
    <div className="landing">
      <div className="landing-head">
        <div className="eyebrow">Fair farm credit · Uttar Pradesh</div>
        <h1>Who are you signing in as?</h1>
        <p className="muted">Farmers, bank officers and the state government work on one shared record. Choose your role and sign in with your ID.</p>
      </div>
      <div className="signin-grid">
        {CARDS.map((c) => <SignInCard key={c.role} card={c} demo={demo[c.role]} />)}
      </div>
      <p className="muted small landing-foot">
        All records are synthetic demonstration data. <button className="link small" onClick={() => go('data')}>View the database schema and SQL console →</button>
      </p>
    </div>
  );
}
