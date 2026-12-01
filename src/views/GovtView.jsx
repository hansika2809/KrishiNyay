import { useMemo, useState } from 'react';
import { query, one } from '../db.js';
import { bankSummary, listApplications, regionSummary } from '../queries.js';
import { pct, inrShort, useDbVersion, todayISO } from '../util.js';
import { Kpi, Tabs, Drawer, Bar, Section, Tone } from '../components/ui.jsx';
import ApplicationList from '../components/ApplicationList.jsx';
import FarmerDetail from '../components/FarmerDetail.jsx';

function BankCard({ b, onOpen }) {
  const hi = pct(b.high_appr, b.high_dec);
  const lo = pct(b.low_appr, b.low_dec);
  const biased = b.high_dec >= 3 && hi != null && lo != null && hi < 40 && lo - hi > 35;
  const delayed = b.overdue >= 3;
  return (
    <button className={`bank-card ${biased || delayed ? 'flagged' : ''}`} onClick={onOpen}>
      <div className="bank-top">
        <div className="bank-logo">{b.short_name.slice(0, 4)}</div>
        <div>
          <div className="bank-name">{b.bank_name}</div>
          <div className="muted small">{b.bank_type} · {b.branches} branch{b.branches > 1 ? 'es' : ''} · {b.total} applications</div>
        </div>
      </div>
      <div className="bank-counts">
        <div><b className="c-ok">{b.approved}</b><span>Accepted</span></div>
        <div><b className="c-warn">{b.pending}</b><span>Pending</span></div>
        <div><b className="c-bad">{b.rejected}</b><span>Rejected</span></div>
        <div><b className={b.overdue ? 'c-bad' : ''}>{b.overdue}</b><span>Overdue</span></div>
      </div>
      <div className="bank-fair">
        <div className="fair-row"><span>High-risk farmers approved</span><b>{hi ?? '—'}{hi != null && '%'}</b></div>
        <Bar value={hi} tone={hi != null && hi < 40 ? 'bad' : 'ok'} />
        <div className="fair-row"><span>Low-risk farmers approved</span><b>{lo ?? '—'}{lo != null && '%'}</b></div>
        <Bar value={lo} tone="muted" />
      </div>
      <div className="bank-flags">
        {biased && <Tone tone="bad">⚠ Avoiding high-risk farmers</Tone>}
        {delayed && <Tone tone="warn">⏱ {b.overdue} past deadline</Tone>}
        {!biased && !delayed && <Tone tone="ok">✓ No red flags</Tone>}
        <span className="muted small">Sanctioned {inrShort(b.sanctioned)}</span>
      </div>
      <div className="bank-open">Open applications →</div>
    </button>
  );
}

function BankDetail({ region, bank, onBack }) {
  const v = useDbVersion();
  const [tab, setTab] = useState('Pending');
  const [sel, setSel] = useState(null);
  const [branch, setBranch] = useState('');
  const rows = useMemo(() => listApplications({ bankId: bank.bank_id, regionId: region.region_id, branchId: branch ? Number(branch) : null }),
    [bank.bank_id, region.region_id, branch, v]);
  const branches = useMemo(() => query('SELECT branch_id, branch_name FROM branch WHERE bank_id=:b AND region_id=:r',
    { ':b': bank.bank_id, ':r': region.region_id }), [bank.bank_id, region.region_id]);
  const by = (s) => rows.filter((r) => r.status === s);
  const overdue = rows.filter((r) => r.status === 'Pending' && r.deadline < todayISO()).length;
  return (
    <div>
      <div className="crumbs">
        <button className="link" onClick={onBack}>Uttar Pradesh</button> ›
        <button className="link" onClick={onBack}>{region.region_name}</button> ›
        <b>{bank.bank_name}</b>
      </div>
      <div className="bank-head">
        <div className="bank-logo lg">{bank.short_name.slice(0, 4)}</div>
        <div style={{ flex: 1 }}>
          <h2>{bank.bank_name} · {region.region_name}</h2>
          <div className="muted">{bank.bank_type} · click a tab, then a farmer to see the full file, risk score and the bank’s reason</div>
        </div>
        {branches.length > 1 && (
          <label className="field-inline">
            <span>Branch</span>
            <select value={branch} onChange={(e) => setBranch(e.target.value)}>
              <option value="">All branches</option>
              {branches.map((b) => <option key={b.branch_id} value={b.branch_id}>{b.branch_name}</option>)}
            </select>
          </label>
        )}
      </div>
      <Tabs value={tab} onChange={setTab} tabs={[
        { key: 'Approved', label: 'Accepted', count: by('Approved').length, tone: 'ok' },
        { key: 'Pending', label: `Pending${overdue ? ` · ${overdue} overdue` : ''}`, count: by('Pending').length, tone: 'warn' },
        { key: 'Rejected', label: 'Rejected', count: by('Rejected').length, tone: 'bad' },
      ]} />
      <Section>
        <ApplicationList key={tab} rows={by(tab)} status={tab} onSelect={setSel} selectedId={sel} />
      </Section>
      <Drawer open={!!sel} onClose={() => setSel(null)} title="Farmer file · Government view">
        {sel && <FarmerDetail appId={sel} mode="govt" />}
      </Drawer>
    </div>
  );
}

export default function GovtView({ officialId }) {
  const v = useDbVersion();
  const official = useMemo(() => one('SELECT * FROM govt_official WHERE official_id = :g', { ':g': officialId }), [officialId]);
  const scoped = official?.region_id || null;   // district officials see only their district
  const regions = useMemo(() => regionSummary().filter((r) => !scoped || r.region_id === scoped), [v, scoped]);
  const [regionId, setRegionId] = useState(scoped || 1);
  const [bankId, setBankId] = useState(null);
  const region = regions.find((r) => r.region_id === regionId);
  const banks = useMemo(() => bankSummary(regionId), [regionId, v]);
  const bank = banks.find((b) => b.bank_id === bankId);

  const state = regions.reduce((s, r) => ({
    total: s.total + r.total, approved: s.approved + r.approved, pending: s.pending + r.pending,
    rejected: s.rejected + r.rejected, overdue: s.overdue + r.overdue, ha: s.ha + r.high_appr, hd: s.hd + r.high_dec,
  }), { total: 0, approved: 0, pending: 0, rejected: 0, overdue: 0, ha: 0, hd: 0 });

  if (bank && region) return <BankDetail region={region} bank={bank} onBack={() => setBankId(null)} />;

  return (
    <div>
      <div className="page-head">
        <div>
          <div className="eyebrow">Department of Agriculture · Government of Uttar Pradesh</div>
          <h1>{scoped ? `Farm Credit Monitoring · ${regions[0]?.region_name}` : 'Farm Credit Monitoring Dashboard'}</h1>
          <p className="muted">Track how banks handle government-backed farm loans: who gets approved, who is rejected and why, and which applications are stuck past their deadline.</p>
        </div>
      </div>

      <div className="kpis">
        <Kpi label={scoped ? 'Applications (district)' : 'Applications (UP)'} value={state.total.toLocaleString('en-IN')} sub={scoped ? official.designation : `${regions.length} districts`} />
        <Kpi label="Accepted" value={state.approved} sub={`${pct(state.approved, state.total)}% of all`} tone="ok" />
        <Kpi label="Pending" value={state.pending} sub={`${state.overdue} past deadline`} tone="warn" />
        <Kpi label="Rejected" value={state.rejected} sub={`${pct(state.rejected, state.total)}% of all`} tone="bad" />
        <Kpi label="High-risk farmers approved" value={`${pct(state.ha, state.hd)}%`} sub="of decided high-risk cases" tone="brand" />
      </div>

      <Section title="Choose a region" right={
        <label className="field-inline big">
          <span>District</span>
          <select value={regionId} disabled={!!scoped} onChange={(e) => { setRegionId(Number(e.target.value)); setBankId(null); }}>
            {regions.map((r) => <option key={r.region_id} value={r.region_id}>{r.region_name} ({r.division} division)</option>)}
          </select>
        </label>
      }>
        {region && (
          <div className="region-strip">
            <span><b>{region.total}</b> applications</span>
            <span className="c-ok"><b>{region.approved}</b> accepted</span>
            <span className="c-warn"><b>{region.pending}</b> pending</span>
            <span className="c-bad"><b>{region.rejected}</b> rejected</span>
            <span className={region.overdue ? 'c-bad' : ''}><b>{region.overdue}</b> overdue</span>
            <span><b>{banks.length}</b> banks operating</span>
          </div>
        )}
        <div className="bank-grid">
          {banks.map((b) => <BankCard key={b.bank_id} b={b} onOpen={() => setBankId(b.bank_id)} />)}
        </div>
      </Section>

      {!scoped && (
      <Section title="All districts at a glance" right={<span className="muted small">Click a row to switch region</span>}>
        <div className="tbl-wrap">
          <table className="tbl tbl-click">
            <thead><tr><th>District</th><th>Division</th><th className="r">Applications</th><th className="r">Accepted</th><th className="r">Pending</th><th className="r">Overdue</th><th className="r">Rejected</th><th>High-risk approval</th></tr></thead>
            <tbody>
              {regions.map((r) => {
                const hr = pct(r.high_appr, r.high_dec);
                return (
                  <tr key={r.region_id} className={r.region_id === regionId ? 'sel' : ''} onClick={() => { setRegionId(r.region_id); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>
                    <td><b>{r.region_name}</b></td><td className="muted">{r.division}</td>
                    <td className="r">{r.total}</td><td className="r c-ok">{r.approved}</td><td className="r c-warn">{r.pending}</td>
                    <td className="r">{r.overdue ? <Tone tone="bad">{r.overdue}</Tone> : 0}</td><td className="r c-bad">{r.rejected}</td>
                    <td><div className="inline-bar"><Bar value={hr} tone={hr < 40 ? 'bad' : 'ok'} /><span>{hr ?? '—'}%</span></div></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Section>
      )}
    </div>
  );
}
