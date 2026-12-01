import { useMemo, useState } from 'react';
import { query } from '../db.js';
import { listApplications, acknowledgeNotice } from '../queries.js';
import { pct, inrShort, useDbVersion, todayISO, fmtDate } from '../util.js';
import { Kpi, Tabs, Drawer, Section } from '../components/ui.jsx';
import ApplicationList from '../components/ApplicationList.jsx';
import FarmerDetail from '../components/FarmerDetail.jsx';

export default function BankView() {
  const v = useDbVersion();
  const banks = useMemo(() => query('SELECT * FROM bank ORDER BY bank_id'), []);
  const [bankId, setBankId] = useState(1);
  const branches = useMemo(() => query(`SELECT br.branch_id, br.branch_name, br.ifsc, r.region_name
      FROM branch br JOIN region r ON r.region_id = br.region_id WHERE br.bank_id = :b ORDER BY r.region_name, br.branch_name`, { ':b': bankId }), [bankId]);
  const [branchId, setBranchId] = useState(null);
  const branch = branches.find((b) => b.branch_id === branchId) || branches[0];
  const bid = branch?.branch_id;
  const officer = useMemo(() => bid && query('SELECT * FROM officer WHERE branch_id=:b ORDER BY officer_id', { ':b': bid })[0], [bid]);
  const rows = useMemo(() => (bid ? listApplications({ branchId: bid }) : []), [bid, v]);
  const notices = useMemo(() => (bid ? query(`SELECT n.*, f.full_name FROM govt_notice n
      JOIN loan_application a ON a.application_id = n.application_id JOIN farmer f ON f.farmer_id = a.farmer_id
      WHERE a.branch_id = :b AND n.acknowledged = 0 ORDER BY n.sent_on DESC`, { ':b': bid }) : []), [bid, v]);
  const [tab, setTab] = useState('Pending');
  const [sel, setSel] = useState(null);
  const [toast, setToast] = useState('');

  const by = (s) => rows.filter((r) => r.status === s);
  const pending = by('Pending');
  const overdue = pending.filter((r) => r.deadline < todayISO()).length;
  const hiPending = pending.filter((r) => r.risk_band === 'High').length;
  const decidedHigh = rows.filter((r) => r.risk_band === 'High' && r.status !== 'Pending');
  const hiRate = pct(decidedHigh.filter((r) => r.status === 'Approved').length, decidedHigh.length);
  const sanctioned = by('Approved').reduce((s, r) => s + (r.sanctioned_amount || 0), 0);

  return (
    <div>
      <div className="page-head">
        <div>
          <div className="eyebrow">Bank officer workspace</div>
          <h1>Loan Applications Queue</h1>
          <p className="muted">Applications are scored by a Random Forest model (100 trees), each with its top reasons. Under government-backed schemes, <b>high-risk farmers are served first</b>: the queue is sorted by risk score, highest on top.</p>
        </div>
        <div className="login-box">
          <label className="field-inline">
            <span>Bank</span>
            <select value={bankId} onChange={(e) => { setBankId(Number(e.target.value)); setBranchId(null); setSel(null); }}>
              {banks.map((b) => <option key={b.bank_id} value={b.bank_id}>{b.bank_name}</option>)}
            </select>
          </label>
          <label className="field-inline">
            <span>Branch</span>
            <select value={bid || ''} onChange={(e) => { setBranchId(Number(e.target.value)); setSel(null); }}>
              {branches.map((b) => <option key={b.branch_id} value={b.branch_id}>{b.region_name} — {b.branch_name}</option>)}
            </select>
          </label>
          {officer && <div className="muted small">Signed in as <b>{officer.officer_name}</b> · {officer.designation} · IFSC {branch.ifsc}</div>}
        </div>
      </div>

      {notices.length > 0 && (
        <div className="alert">
          <div className="alert-title">🔔 {notices.length} notice{notices.length > 1 ? 's' : ''} from the State Government</div>
          <ul>
            {notices.slice(0, 4).map((n) => (
              <li key={n.notice_id}>
                <span className="muted small">{fmtDate(n.sent_on)}</span> {n.full_name}: {n.message}
                <span className="alert-actions">
                  <button className="btn sm" onClick={() => { setSel(n.application_id); setTab('Pending'); }}>Open file</button>
                  <button className="btn ghost sm" onClick={() => acknowledgeNotice(n.notice_id)}>Acknowledge</button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="kpis">
        <Kpi label="Pending decisions" value={pending.length} sub={`${hiPending} high-risk`} tone="warn" />
        <Kpi label="Past deadline" value={overdue} sub="visible to Govt" tone={overdue ? 'bad' : 'ok'} />
        <Kpi label="Accepted" value={by('Approved').length} sub={`${inrShort(sanctioned)} sanctioned`} tone="ok" />
        <Kpi label="Rejected" value={by('Rejected').length} tone="bad" />
        <Kpi label="High-risk approval rate" value={hiRate == null ? '—' : `${hiRate}%`} sub="monitored by Govt" tone="brand" />
      </div>

      {toast && <div className="toast" onAnimationEnd={() => setToast('')}>{toast}</div>}

      <Tabs value={tab} onChange={setTab} tabs={[
        { key: 'Pending', label: 'Pending queue', count: pending.length, tone: 'warn' },
        { key: 'Approved', label: 'Accepted', count: by('Approved').length, tone: 'ok' },
        { key: 'Rejected', label: 'Rejected', count: by('Rejected').length, tone: 'bad' },
      ]} />
      <Section>
        <ApplicationList key={tab + bid} rows={by(tab)} status={tab} onSelect={setSel} selectedId={sel} showBranch={false} />
      </Section>

      <Drawer open={!!sel} onClose={() => setSel(null)} title="Applicant file · Bank view">
        {sel && <FarmerDetail appId={sel} mode="bank" onDecided={(d) => { setSel(null); setToast(`Decision recorded: ${d === 'Approved' ? 'loan granted' : 'loan rejected'}. Government dashboard updated.`); }} />}
      </Drawer>
    </div>
  );
}
