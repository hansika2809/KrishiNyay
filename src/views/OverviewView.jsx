import { useMemo } from 'react';
import { one } from '../db.js';
import { getModel } from '../model.js';
import { todayISO, useDbVersion, inrShort } from '../util.js';

const pc = (v, d = 1) => `${(v * 100).toFixed(d)}%`;

function useLiveStats() {
  const v = useDbVersion();
  return useMemo(() => one(`
    SELECT COUNT(*)                                                    AS apps,
           COUNT(DISTINCT farmer_id)                                   AS farmers,
           COUNT(DISTINCT bank_id)                                     AS banks,
           COUNT(DISTINCT region_id)                                   AS districts,
           SUM(status = 'Pending' AND deadline < :t)                   AS overdue,
           SUM(status = 'Pending')                                     AS pending,
           SUM(risk_band = 'High')                                     AS high,
           SUM(risk_band = 'High' AND status = 'Approved')             AS high_appr,
           SUM(risk_band = 'High' AND status <> 'Pending')             AS high_dec,
           SUM(risk_band = 'Low' AND status = 'Approved')              AS low_appr,
           SUM(risk_band = 'Low' AND status <> 'Pending')              AS low_dec,
           SUM(status = 'Rejected' AND reason IS NOT NULL)             AS reasons,
           SUM(CASE WHEN status = 'Approved' THEN sanctioned_amount END) AS sanctioned
      FROM v_application`, { ':t': todayISO() }), [v]);
}

const go = (r) => { window.location.hash = '/' + r; };

export default function OverviewView() {
  const s = useLiveStats();
  const m = getModel();
  const c = m.comparison;
  const hiRate = s.high_appr / Math.max(s.high_dec, 1);
  const loRate = s.low_appr / Math.max(s.low_dec, 1);
  const relDrop = (c.dt.bad_rate_at_approval - c.rf.bad_rate_at_approval) / c.dt.bad_rate_at_approval;

  return (
    <div className="ov">
      <section className="ov-hero">
        <div className="eyebrow">KrishiNyay · fair farm credit for Uttar Pradesh</div>
        <h1>Government-backed farm loans exist for the farmers banks see as risky. Banks still quietly turn those farmers away.</h1>
        <p>
          KrishiNyay puts the farmer, the bank officer and the state government on one shared record: every application gets
          an explainable risk score, every decision needs a written reason and a deadline, and the government can see which
          banks are avoiding the farmers the schemes were built for.
        </p>
        <div className="row-gap">
          <button className="btn primary" onClick={() => go('govt')}>Open the government dashboard →</button>
          <button className="btn ghost-light" onClick={() => go('model')}>See the risk model results</button>
        </div>
      </section>

      <div className="ov-pss">
        <section className="ov-col">
          <div className="ov-step">1 · The problem</div>
          <ul>
            <li><b>Farmers</b> apply on paper, wait without a deadline and are often told “insufficient collateral”, even when the scheme’s government guarantee covers the loan.</li>
            <li><b>Bank officers</b> judge risk by gut feel. They can’t compare applicants, and it’s safer for them to reject a small farmer than to approve one.</li>
            <li><b>The government</b> pays the guarantee but can’t see who was rejected, why, or how long cases sat pending.</li>
          </ul>
        </section>
        <section className="ov-col">
          <div className="ov-step">2 · The solution</div>
          <ul>
            <li><b>Digital application</b> in 5 steps, written straight into a normalised database (17 tables), so land, livestock and existing loans are captured once.</li>
            <li><b>Explainable risk score</b> from a {m.n_estimators}-tree Random Forest, with the top reasons shown to the officer and the farmer.</li>
            <li><b>Accountability loop</b>: mandatory reasons, SLA deadlines per scheme, and government notices to banks that avoid high-risk farmers or sit on files.</li>
          </ul>
        </section>
        <section className="ov-col ov-col-result">
          <div className="ov-step">3 · The result</div>
          <div className="ov-big">{pc(c.dt.bad_rate_at_approval)} → <b>{pc(c.rf.bad_rate_at_approval)}</b></div>
          <div className="small">defaulters among approved loans at the same {pc(m.approval_rate, 0)} approval rate: <b>{Math.round(relDrop * 100)}% fewer bad loans</b> after moving from one decision tree to a Random Forest.</div>
          <div className="ov-mini">
            <span>Defaulters caught <b>{pc(c.dt.recall, 0)} → {pc(c.rf.recall, 0)}</b></span>
            <span>ROC-AUC <b>{c.dt.roc_auc.toFixed(3)} → {c.rf.roc_auc.toFixed(3)}</b></span>
            <span>Accuracy <b>{pc(c.dt.accuracy)} → {pc(c.rf.accuracy)}</b></span>
          </div>
          <button className="link" onClick={() => go('model')}>Full comparison →</button>
        </section>
      </div>

      <section className="card">
        <div className="card-head"><h3>What the government sees today</h3><span className="muted small">live from the in-browser database · synthetic data</span></div>
        <div className="kpis">
          <div className="kpi"><div className="kpi-label">Applications</div><div className="kpi-value">{s.apps.toLocaleString('en-IN')}</div><div className="kpi-sub">{s.districts} districts · {s.banks} banks</div></div>
          <div className="kpi kpi-bad"><div className="kpi-label">Approval gap</div><div className="kpi-value">{Math.round((loRate - hiRate) * 100)} pts</div><div className="kpi-sub">low-risk {pc(loRate, 0)} vs high-risk {pc(hiRate, 0)} approved</div></div>
          <div className="kpi kpi-warn"><div className="kpi-label">Past deadline</div><div className="kpi-value">{s.overdue}</div><div className="kpi-sub">of {s.pending} pending files</div></div>
          <div className="kpi kpi-ok"><div className="kpi-label">Credit sanctioned</div><div className="kpi-value">{inrShort(s.sanctioned)}</div><div className="kpi-sub">every decision has a written reason</div></div>
        </div>
      </section>

      <section className="card">
        <div className="card-head"><h3>Walk through it: one loan, three users</h3><span className="muted small">suggested demo order, about 4 minutes</span></div>
        <div className="journey">
          <button className="jcard" onClick={() => go('farmer')}>
            <span className="jnum">1</span><span className="jicon">🌾</span>
            <b>Farmer applies</b>
            <span>Use “Fill sample · sharecropper”. The application is written to 6 tables in one transaction and scored instantly.</span>
          </button>
          <button className="jcard" onClick={() => go('bank')}>
            <span className="jnum">2</span><span className="jicon">🏦</span>
            <b>Bank officer decides</b>
            <span>The queue is sorted highest-risk first. Open the farmer, read the reasons behind the score, and approve or reject with a written reason.</span>
          </button>
          <button className="jcard" onClick={() => go('govt')}>
            <span className="jnum">3</span><span className="jicon">🏛️</span>
            <b>Government monitors</b>
            <span>Pick a district and see which banks avoid high-risk farmers or miss deadlines. Send a notice in one click.</span>
          </button>
          <button className="jcard" onClick={() => go('model')}>
            <span className="jnum">4</span><span className="jicon">📈</span>
            <b>Model v1 → v2</b>
            <span>Decision Tree vs Random Forest on {m.metrics.test_rows.toLocaleString('en-IN')} unseen farmers, plus a live what-if simulator.</span>
          </button>
        </div>
      </section>

      <section className="card ov-metrics">
        <div className="card-head"><h3>How we’d measure success after launch</h3></div>
        <div className="grid-3">
          <div><div className="ov-step">North star</div><b>Eligible small farmers who get credit on time</b><p className="muted small">approved within the scheme’s deadline, as a share of eligible applicants</p></div>
          <div><div className="ov-step">Guardrail</div><b>Default rate of the approved book</b><p className="muted small">inclusion must not come from approving loans that fail</p></div>
          <div><div className="ov-step">Fairness &amp; speed</div><b>High- vs low-risk approval gap · median days to decision</b><p className="muted small">tracked per bank and district on the government dashboard</p></div>
        </div>
      </section>
    </div>
  );
}
