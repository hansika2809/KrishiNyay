import { useMemo, useState } from 'react';
import Avatar from './Avatar.jsx';
import { RiskBadge, StatusPill, Tone } from './ui.jsx';
import { applicationDetail, recordDecision, sendNotice } from '../queries.js';
import { inr, fmtDate, age, deadlineInfo, daysBetween, useDbVersion } from '../util.js';
import { fmtFeature, unitOf } from '../model.js';
import { one } from '../db.js';

function RiskMeter({ score }) {
  return (
    <div className="meter">
      <div className="meter-track">
        <span className="z z-low" /><span className="z z-med" /><span className="z z-high" />
      </div>
      <div className="meter-pin" style={{ left: `${score}%` }}><span>{score}</span></div>
      <div className="meter-scale"><span>0 · Low</span><span>30</span><span>55</span><span>High · 100</span></div>
    </div>
  );
}

function DecisionPath({ path, score, band }) {
  return (
    <ol className="dpath">
      {path.map((s, i) => (
        <li key={i}>
          <span className="dpath-q">{s.label} {s.op === '<=' ? '≤' : '>'} {fmtFeature(s.threshold, unitOf(s.feature))}?</span>
          <span className="dpath-a">applicant: <b>{fmtFeature(s.value, unitOf(s.feature))}</b> → {s.op === '<=' ? 'Yes' : 'No'}</span>
        </li>
      ))}
      <li className="dpath-leaf">Leaf reached → <b>{score}/100 · {band} risk</b></li>
    </ol>
  );
}

const APPROVE_CHIPS = [
  'Approved under govt-backed scheme; credit guarantee covers the exposure.',
  'Repayment capacity adequate from crop and dairy income.',
  'Land records verified; sanctioned as per scale of finance.',
];
const REJECT_CHIPS = [
  'Existing loan overdue; applicant advised to regularise dues and re-apply.',
  'Land record (khatauni) does not match declared khasra numbers.',
  'Documents incomplete: lease agreement not submitted.',
];

function DecisionForm({ d, onDone }) {
  const { app } = d;
  const [decision, setDecision] = useState('Approved');
  const [reason, setReason] = useState('');
  const [amount, setAmount] = useState(app.amount_requested);
  const [err, setErr] = useState('');
  const officer = one('SELECT officer_id, officer_name, designation FROM officer WHERE branch_id = :b ORDER BY officer_id LIMIT 1', { ':b': app.branch_id });
  const guaranteed = app.risk_band === 'High' && app.govt_guarantee_pct >= 50;

  function submit() {
    if (reason.trim().length < 10) { setErr('Please write a clear reason (at least 10 characters). The government can see it.'); return; }
    if (decision === 'Approved' && (!amount || amount <= 0 || amount > app.amount_requested)) { setErr('Sanctioned amount must be between 1 and the requested amount.'); return; }
    recordDecision({ appId: app.application_id, officerId: officer.officer_id, decision, reason: reason.trim(), sanctioned: Number(amount) });
    onDone?.(decision);
  }

  return (
    <div className="decide">
      <h4>Record decision</h4>
      <div className="seg seg-lg">
        <button className={decision === 'Approved' ? 'on ok' : ''} onClick={() => setDecision('Approved')}>✓ Grant loan</button>
        <button className={decision === 'Rejected' ? 'on bad' : ''} onClick={() => setDecision('Rejected')}>✕ Reject</button>
      </div>
      {decision === 'Rejected' && guaranteed && (
        <div className="callout warn">
          This is a <b>high-risk</b> farmer under <b>{app.scheme_code}</b>, which carries a <b>{app.govt_guarantee_pct}% government guarantee</b>.
          “Insufficient collateral” is not a valid reason for this scheme. Rejections are reviewed by the State Government.
        </div>
      )}
      {decision === 'Approved' && (
        <label className="field">
          <span>Sanctioned amount (₹)</span>
          <input type="number" value={amount} onChange={(e) => setAmount(e.target.value)} max={app.amount_requested} />
        </label>
      )}
      <label className="field">
        <span>Reason for {decision === 'Approved' ? 'granting' : 'rejecting'} <em>(visible to Government)</em></span>
        <textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Explain the decision…" />
      </label>
      <div className="chips">
        {(decision === 'Approved' ? APPROVE_CHIPS : REJECT_CHIPS).map((c) => (
          <button key={c} className="chip" onClick={() => setReason(c)}>{c}</button>
        ))}
      </div>
      {err && <div className="callout bad">{err}</div>}
      <div className="row-end">
        <span className="muted small">Signed by {officer.officer_name}, {officer.designation}</span>
        <button className={`btn ${decision === 'Approved' ? 'primary' : 'danger'}`} onClick={submit}>
          Submit {decision === 'Approved' ? 'approval' : 'rejection'}
        </button>
      </div>
    </div>
  );
}

function NoticeForm({ d }) {
  const { app } = d;
  const dl = deadlineInfo(app);
  const [msg, setMsg] = useState(
    `Application #${app.application_id} (${app.scheme_code}) of ${d.farmer.full_name} is ${dl.overdue ? dl.label.toLowerCase() : 'pending'}. ` +
    'Please decide and record reasons within 7 days, failing which the matter will be escalated to the Lead District Manager.');
  const [sent, setSent] = useState(false);
  return (
    <div className="decide">
      <h4>Prompt the bank</h4>
      <textarea rows={3} value={msg} onChange={(e) => setMsg(e.target.value)} />
      <div className="row-end">
        {sent && <span className="tone tone-ok">Notice sent to {app.short_name} {app.branch_name}</span>}
        <button className="btn warn" onClick={() => { sendNotice(app.application_id, msg); setSent(true); }}>🔔 Send notice to branch</button>
      </div>
    </div>
  );
}

export default function FarmerDetail({ appId, mode = 'govt', onDecided }) {
  const v = useDbVersion();
  const d = useMemo(() => applicationDetail(appId), [appId, v]);
  if (!d) return null;
  const { app, farmer: f, land, livestock, loans, crops, notices, path } = d;
  const dl = deadlineInfo(app);
  const lvTotal = livestock.reduce((s, x) => s + x.value, 0);
  const govt = mode === 'govt';
  const took = app.decided_on ? daysBetween(app.applied_on, app.decided_on) : null;

  return (
    <div className="detail">
      <div className="detail-hero">
        <Avatar id={f.farmer_id} gender={f.gender} photo={f.photo} size={96} ring />
        <div className="detail-id">
          <h2>{f.full_name}</h2>
          <div className="muted">{govt ? `S/o / W/o ${f.father_name} · ` : ''}{f.gender}, {age(f.dob)} yrs · {f.village}, {f.region_name}</div>
          <div className="tags">
            <span className="tag">{f.farmer_category} farmer</span>
            <span className="tag">{f.social_category}</span>
            <span className="tag">Aadhaar ••••{f.aadhaar_last4}</span>
            {govt && <span className="tag">📞 {f.phone}</span>}
          </div>
        </div>
        <div className="detail-status">
          <StatusPill status={app.status} />
          <Tone tone={dl.tone}>{dl.label}</Tone>
        </div>
      </div>

      <div className="grid-2">
        <div className="panel">
          <h4>Loan application #{app.application_id}</h4>
          <dl className="kv">
            <dt>Scheme</dt><dd>{app.scheme_name} <span className="muted">({app.scheme_code})</span></dd>
            <dt>Govt guarantee</dt><dd>{app.govt_guarantee_pct}% of loan</dd>
            <dt>Amount requested</dt><dd className="num">{inr(app.amount_requested)}</dd>
            <dt>Purpose</dt><dd>{app.purpose}</dd>
            <dt>Tenure</dt><dd>{app.tenure_months} months @ {app.interest_rate}%</dd>
            <dt>Bank / branch</dt><dd>{app.bank_name}, {app.branch_name} <span className="muted">({app.ifsc})</span></dd>
            <dt>Applied on</dt><dd>{fmtDate(app.applied_on)}</dd>
            <dt>Decision due by</dt><dd>{fmtDate(app.deadline)} <span className="muted">({app.sla_days}-day limit)</span></dd>
            {crops.length > 0 && <><dt>Crops planned</dt><dd>{crops.map((c) => `${c.crop_name} (${c.season}, ${c.area_acres} ac)`).join(', ')}</dd></>}
          </dl>
        </div>

        <div className="panel">
          <div className="row-between">
            <h4>Decision-tree risk score</h4>
            <RiskBadge score={app.risk_score} band={app.risk_band} big />
          </div>
          <RiskMeter score={app.risk_score} />
          <div className="small muted" style={{ margin: '10px 0 4px' }}>Why this score: the path the tree followed</div>
          <DecisionPath path={path} score={app.risk_score} band={app.risk_band} />
        </div>
      </div>

      {app.status !== 'Pending' ? (
        <div className={`panel verdict verdict-${app.status.toLowerCase()}`}>
          <div className="row-between">
            <h4>{app.status === 'Approved' ? 'Why the loan was granted' : 'Why the loan was rejected'}</h4>
            <StatusPill status={app.status} />
          </div>
          <blockquote>“{app.reason}”</blockquote>
          <div className="verdict-meta">
            <span>By <b>{app.officer_name}</b>, {app.designation}</span>
            <span>on {fmtDate(app.decided_on)}</span>
            <span>took {took} days (limit {app.sla_days})</span>
            {app.status === 'Approved' && <span>Sanctioned <b>{inr(app.sanctioned_amount)}</b></span>}
          </div>
          {govt && app.status === 'Rejected' && app.risk_band !== 'Low' && app.govt_guarantee_pct >= 50 && /collateral|assets|account|exposure/i.test(app.reason) && (
            <div className="callout warn">⚠ Flag: rejection of a {app.risk_band.toLowerCase()}-risk farmer on collateral/account grounds under a scheme with {app.govt_guarantee_pct}% government guarantee.</div>
          )}
        </div>
      ) : (
        mode === 'bank' ? <DecisionForm d={d} onDone={onDecided} /> : <NoticeForm d={d} />
      )}

      <div className="grid-2">
        <div className="panel">
          <h4>Land holdings <span className="muted small">· {f.total_land_acres.toFixed(2)} acres total, {f.owned_land_acres.toFixed(2)} owned</span></h4>
          <table className="tbl">
            <thead><tr><th>Khasra no.</th><th>Area</th><th>Ownership</th><th>Irrigation</th></tr></thead>
            <tbody>{land.map((l) => <tr key={l.land_id}><td>{l.khasra_no}</td><td>{l.area_acres} ac</td><td>{l.ownership}</td><td>{l.irrigation}</td></tr>)}</tbody>
          </table>
        </div>
        <div className="panel">
          <h4>Livestock <span className="muted small">· value {inr(lvTotal)}</span></h4>
          {livestock.length ? (
            <table className="tbl">
              <thead><tr><th>Animal</th><th>Count</th><th>Value / head</th><th>Value</th></tr></thead>
              <tbody>{livestock.map((l) => <tr key={l.animal_name}><td>{l.animal_name}</td><td>{l.head_count}</td><td>{inr(l.unit_value)}</td><td>{inr(l.value)}</td></tr>)}</tbody>
            </table>
          ) : <div className="muted small">No livestock declared.</div>}
        </div>
      </div>

      <div className="grid-2">
        <div className="panel">
          <h4>Income & household</h4>
          <dl className="kv">
            <dt>Annual income</dt><dd className="num">{inr(f.annual_income)}</dd>
            <dt>Family size</dt><dd>{f.family_size}</dd>
            <dt>Registered</dt><dd>{fmtDate(f.registered_on)}</dd>
          </dl>
        </div>
        <div className="panel">
          <h4>Existing loans</h4>
          {loans.length ? (
            <table className="tbl">
              <thead><tr><th>Lender</th><th>Outstanding</th><th>Overdue</th></tr></thead>
              <tbody>{loans.map((l) => <tr key={l.existing_loan_id}><td>{l.lender_name}</td><td>{inr(l.outstanding_amount)}</td>
                <td>{l.overdue_months ? <Tone tone="bad">{l.overdue_months} mo</Tone> : <Tone tone="ok">Regular</Tone>}</td></tr>)}</tbody>
            </table>
          ) : <div className="muted small">No existing loans.</div>}
        </div>
      </div>

      {notices.length > 0 && (
        <div className="panel">
          <h4>Government notices on this application</h4>
          <ul className="notices">
            {notices.map((n) => (
              <li key={n.notice_id}><span className="muted small">{fmtDate(n.sent_on)}</span> {n.message}
                {n.acknowledged ? <Tone tone="ok">Acknowledged</Tone> : <Tone tone="warn">Awaiting bank</Tone>}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
