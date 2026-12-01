import { useMemo, useState } from 'react';
import { query, one } from '../db.js';
import { fmtOfficerId } from '../session.js';
import { listApplications, acknowledgeNotice } from '../queries.js';
import { pct, inrShort, useDbVersion, todayISO, fmtDate } from '../util.js';
import { Kpi, Tabs, Drawer, Section } from '../components/ui.jsx';
import ApplicationList from '../components/ApplicationList.jsx';
import FarmerDetail from '../components/FarmerDetail.jsx';

export default function BankView({ officerId }) {
  const v = useDbVersion();
  // The officer's ID fixes the branch: each officer only sees their own branch's queue.
  const officer = useMemo(() => one(`SELECT o.*, br.branch_name, br.ifsc, b.bank_name, r.region_name
      FROM officer o JOIN branch br ON br.branch_id = o.branch_id JOIN bank b ON b.bank_id = br.bank_id
      JOIN region r ON r.region_id = br.region_id WHERE o.officer_id = :o`, { ':o': officerId }), [officerId]);
  const bid = officer?.branch_id;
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
        {officer && (
          <div className="login-box">
            <b>{officer.bank_name}</b>
            <span>{officer.branch_name} · {officer.region_name}</span>
            <span className="muted small">{officer.officer_name} · {officer.designation} · {fmtOfficerId(officer.officer_id)} · IFSC {officer.ifsc}</span>
          </div>
        )}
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
        {sel && <FarmerDetail appId={sel} mode="bank" officerId={officerId} onDecided={(d) => { setSel(null); setToast(`Decision recorded: ${d === 'Approved' ? 'loan granted' : 'loan rejected'}. Government dashboard updated.`); }} />}
      </Drawer>
    </div>
  );
}
