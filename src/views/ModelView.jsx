import { useMemo, useState } from 'react';
import { getModel, predict, predictV1, featuresFromInputs, fmtFeature, bandOf } from '../model.js';
import { RiskBadge } from '../components/ui.jsx';
import LineChart from '../components/LineChart.jsx';
import Reasons from '../components/Reasons.jsx';
import { inr } from '../util.js';

const V1 = { name: 'v1 · Decision Tree', short: 'v1 Tree', color: '#c2710c', dashed: true };
const V2 = { name: 'v2 · Random Forest', short: 'v2 Forest', color: '#166534' };
const pc = (v, d = 1) => `${(v * 100).toFixed(d)}%`;

function Headline({ label, v1, v2, fmt, better, note }) {
  const delta = v2 - v1;
  return (
    <div className="hl">
      <div className="hl-label">{label}</div>
      <div className="hl-vals">
        <span className="hl-old">{fmt(v1)}</span>
        <span className="hl-arrow">→</span>
        <span className="hl-new">{fmt(v2)}</span>
      </div>
      <div className={`hl-delta ${(better === 'down' ? delta < 0 : delta > 0) ? 'good' : 'bad'}`}>{note}</div>
    </div>
  );
}

function Scorecard({ c }) {
  const rows = [
    ['Accuracy', 'share of test farmers classified correctly', 'accuracy', (v) => pc(v), 'up', c.ceiling.accuracy],
    ['ROC-AUC', 'how well it ranks risky above safe (1.0 = perfect)', 'roc_auc', (v) => v.toFixed(3), 'up', c.ceiling.roc_auc],
    ['Defaulters caught (recall)', 'of farmers who defaulted, how many were flagged', 'recall', (v) => pc(v), 'up'],
    ['Precision', 'of flagged farmers, how many really defaulted', 'precision', (v) => pc(v), 'up'],
    ['Defaulters among approved', `if the bank approves its ${pc(getModel().approval_rate, 0)} lowest-risk`, 'bad_rate_at_approval', (v) => pc(v, 2), 'down'],
    ['Brier score', 'calibration error of the probability (lower is better)', 'brier', (v) => v.toFixed(4), 'down'],
  ];
  return (
    <table className="tbl scorecard">
      <thead><tr><th>Metric</th><th className="num">v1 Tree</th><th className="num">v2 Forest</th><th className="num">Change</th><th className="num">Best possible*</th></tr></thead>
      <tbody>
        {rows.map(([name, hint, k, fmt, dir, ceil]) => {
          const d = c.rf[k] - c.dt[k];
          const good = dir === 'up' ? d > 0 : d < 0;
          return (
            <tr key={k}>
              <td><b>{name}</b><div className="muted small">{hint}</div></td>
              <td className="num">{fmt(c.dt[k])}</td>
              <td className="num"><b>{fmt(c.rf[k])}</b></td>
              <td className={`num ${good ? 'c-ok' : 'c-bad'}`}>{d > 0 ? '▲' : '▼'} {good ? 'better' : 'worse'} · {k ==='roc_auc' || k === 'brier' ? Math.abs(d).toFixed(k === 'brier' ? 4 : 3) : `${Math.abs(d * 100).toFixed(2)} pp`}</td>
              <td className="num muted">{ceil != null ? fmt(ceil) : '—'}</td>
            </tr>
          );
        })}
        <tr><td><b>5-fold cross-validated ROC-AUC</b><div className="muted small">same comparison on 5 different splits</div></td>
          <td className="num">{c.cv_auc.dt.toFixed(3)}</td><td className="num"><b>{c.cv_auc.rf.toFixed(3)}</b></td>
          <td className="num c-ok">▲ {(c.cv_auc.rf - c.cv_auc.dt).toFixed(3)}</td><td className="num muted">—</td></tr>
      </tbody>
    </table>
  );
}

const PRESETS = {
  'Marginal sharecropper': { total_land: 1.2, owned_land: 0, irrigated_pct: 30, livestock_value: 45000, income: 70000, loan: 110000, outstanding: 40000, overdue_months: 3, family_size: 7 },
  'Small owner, tubewell': { total_land: 3, owned_land: 2.5, irrigated_pct: 80, livestock_value: 110000, income: 190000, loan: 200000, outstanding: 0, overdue_months: 0, family_size: 5 },
  'Large farmer, tractor loan': { total_land: 14, owned_land: 12, irrigated_pct: 90, livestock_value: 200000, income: 620000, loan: 700000, outstanding: 150000, overdue_months: 0, family_size: 6 },
};
const FIELDS = [
  ['total_land', 'Total land (acres)', 0.2, 20, 0.1],
  ['owned_land', 'Owned land (acres)', 0, 20, 0.1],
  ['irrigated_pct', 'Irrigated share (%)', 0, 100, 5],
  ['income', 'Annual income (₹)', 20000, 1000000, 5000],
  ['loan', 'Loan requested (₹)', 20000, 2000000, 5000],
  ['livestock_value', 'Livestock value (₹)', 0, 500000, 5000],
  ['outstanding', 'Existing loans outstanding (₹)', 0, 600000, 5000],
  ['overdue_months', 'Longest overdue (months)', 0, 10, 1],
  ['family_size', 'Family size', 1, 12, 1],
];
const fmtField = (k, v) => (['income', 'loan', 'livestock_value', 'outstanding'].includes(k) ? inr(v) : k === 'irrigated_pct' ? `${v}%` : v);

function Simulator() {
  const [preset, setPreset] = useState('Marginal sharecropper');
  const [v, setV] = useState(PRESETS[preset]);
  const feats = useMemo(() => featuresFromInputs(v), [v]);
  const rf = useMemo(() => predict(feats), [feats]);
  const v1 = useMemo(() => predictV1(feats), [feats]);
  const ms = useMemo(() => {
    const t0 = performance.now();
    for (let i = 0; i < 200; i++) predict(feats);
    return (performance.now() - t0) / 200;
  }, [feats]);
  const set = (k, x) => setV((o) => ({ ...o, [k]: Number(x), ...(k === 'total_land' && o.owned_land > x ? { owned_land: Number(x) } : {}) }));
  return (
    <div className="sim">
      <div className="sim-inputs">
        <div className="chips">
          {Object.keys(PRESETS).map((p) => (
            <button key={p} className={`chip ${p === preset ? 'chip-on' : ''}`} onClick={() => { setPreset(p); setV(PRESETS[p]); }}>{p}</button>
          ))}
        </div>
        {FIELDS.map(([k, label, min, max, step]) => (
          <label key={k} className="sim-field">
            <span>{label}<b>{fmtField(k, v[k])}</b></span>
            <input type="range" min={min} max={k === 'owned_land' ? v.total_land : max} step={step} value={v[k]} onChange={(e) => set(k, e.target.value)} />
          </label>
        ))}
        <div className="sim-derived">
          <span>Loan ÷ income <b>{fmtFeature(feats.loan_to_income, 'x')}</b></span>
          <span>Collateral cover <b>{fmtFeature(feats.collateral_cover, 'x')}</b></span>
          <span>Debt ÷ income <b>{fmtFeature(feats.debt_to_income, 'x')}</b></span>
        </div>
      </div>
      <div className="sim-out">
        <div className="sim-scores">
          <div className="sim-score v2"><div className="muted small">v2 Random Forest</div><RiskBadge score={rf.score} band={rf.band} big /></div>
          {v1 && <div className="sim-score v1"><div className="muted small">v1 Decision Tree</div><RiskBadge score={v1.score} band={bandOf(v1.score)} big /></div>}
        </div>
        <div className="small muted" style={{ margin: '6px 0' }}>
          Move a slider: the forest's score changes smoothly, while the single tree jumps between a few fixed leaf values.
          Scored in your browser in {ms < 1 ? ms.toFixed(2) : ms.toFixed(1)} ms.
        </div>
        <Reasons explain={rf.explain} score={rf.score} />
      </div>
    </div>
  );
}

function TreeNode({ m, t, id, depth = 0 }) {
  const [open, setOpen] = useState(depth < 2);
  const score = Math.round(t.p[id] * 100);
  const band = bandOf(score);
  if (t.f[id] === -1) {
    return <div className={`tleaf risk-${band === 'High' ? 'high' : band === 'Medium' ? 'med' : 'low'}`}>Leaf · risk <b>{score}</b> ({band})</div>;
  }
  const f = m.features[t.f[id]];
  return (
    <div className="tnode">
      <button className="tq" onClick={() => setOpen(!open)}>
        <span>{open ? '▾' : '▸'}</span> {f.label} ≤ <b>{fmtFeature(t.t[id], f.unit)}</b>?
        <span className="muted small"> · {score}% default here</span>
      </button>
      {open && (
        <div className="tkids">
          <div><span className="tlabel yes">Yes</span><TreeNode m={m} t={t} id={t.l[id]} depth={depth + 1} /></div>
          <div><span className="tlabel no">No</span><TreeNode m={m} t={t} id={t.r[id]} depth={depth + 1} /></div>
        </div>
      )}
    </div>
  );
}

function TreeExplorer({ m }) {
  const [which, setWhich] = useState(0);
  const t = which === -1 ? m.dt_tree : m.trees[which];
  const leaves = t.f.filter((x) => x === -1).length;
  return (
    <div>
      <div className="row-gap" style={{ marginBottom: 10 }}>
        <label className="small">Show&nbsp;
          <select value={which} onChange={(e) => setWhich(Number(e.target.value))}>
            {m.dt_tree && <option value={-1}>v1 Decision Tree (old model)</option>}
            {m.trees.map((_, i) => <option key={i} value={i}>v2 forest · tree #{i + 1} of {m.trees.length}</option>)}
          </select>
        </label>
        <span className="muted small">{t.f.length} nodes · {leaves} leaves</span>
      </div>
      <div className="tree"><TreeNode key={which} m={m} t={t} id={0} /></div>
    </div>
  );
}

export default function ModelView() {
  const m = getModel();
  const c = m.comparison;
  const rfImp = Object.entries(m.feature_importance).sort((a, b) => b[1] - a[1]);
  const label = Object.fromEntries(m.features.map((f) => [f.key, f.label]));
  const relDrop = (c.dt.bad_rate_at_approval - c.rf.bad_rate_at_approval) / c.dt.bad_rate_at_approval;
  const gapClosed = (c.rf.roc_auc - c.dt.roc_auc) / (c.ceiling.roc_auc - c.dt.roc_auc);
  const defaulters = c.rf.confusion[1][0] + c.rf.confusion[1][1];
  return (
    <div>
      <div className="page-head">
        <div>
          <div className="eyebrow">Risk model · v1 → v2</div>
          <h1>From one Decision Tree to a Random Forest</h1>
          <p className="muted">
            The same 11 farmer features, now scored by {m.n_estimators} trees that each learn from a different random sample of farmers and vote.
            Measured on {m.metrics.test_rows.toLocaleString('en-IN')} farmers the model never saw during training.
          </p>
        </div>
      </div>

      <div className="hl-grid">
        <Headline label={`Defaulters among approved loans (at ${pc(m.approval_rate, 0)} approval)`} v1={c.dt.bad_rate_at_approval} v2={c.rf.bad_rate_at_approval}
          fmt={(x) => pc(x)} better="down" note={`${Math.round(relDrop * 100)}% fewer bad loans for the same number of approvals`} />
        <Headline label="Defaulters caught before lending" v1={c.dt.recall} v2={c.rf.recall} fmt={(x) => pc(x)}
          note={`${c.dt.defaults_missed - c.rf.defaults_missed} more of ${defaulters.toLocaleString('en-IN')} defaulters flagged`} />
        <Headline label="Ranking quality (ROC-AUC)" v1={c.dt.roc_auc} v2={c.rf.roc_auc} fmt={(x) => x.toFixed(3)}
          note={`closes ${Math.round(gapClosed * 100)}% of the gap to the best possible (${c.ceiling.roc_auc.toFixed(3)})`} />
        <Headline label="Accuracy" v1={c.dt.accuracy} v2={c.rf.accuracy} fmt={(x) => pc(x)}
          note={`best possible on this data: ${pc(c.ceiling.accuracy)}`} />
      </div>

      <div className="grid-2">
        <section className="card">
          <h3 className="chart-title">Bad loans at every approval rate</h3>
          <p className="muted small chart-sub">If a bank approves its X% lowest-risk applicants, what share of them later default? Lower is better. The forest is lower at every rate.</p>
          <LineChart ariaLabel="Default rate among approved loans by approval rate, v1 vs v2"
            series={[{ ...V1, points: c.dt.approval_curve }, { ...V2, points: c.rf.approval_curve }]}
            xDomain={[0.3, 0.95]} yDomain={[0, Math.ceil(Math.max(...c.dt.approval_curve.map((p) => p[1]), ...c.rf.approval_curve.map((p) => p[1])) * 20) / 20]} xTicks={13} yTicks={4}
            xFmt={(x) => `${Math.round(x * 100)}%`} yFmt={(y) => `${(y * 100).toFixed(1)}%`}
            xLabel="Approval rate" yLabel="Defaulters among approved" />
        </section>
        <section className="card">
          <h3 className="chart-title">ROC curve</h3>
          <p className="muted small chart-sub">Each point is a cut-off: share of defaulters caught vs share of good farmers wrongly flagged. Further up-left is better.</p>
          <LineChart ariaLabel="ROC curve, v1 vs v2" diagonal
            series={[{ ...V1, points: c.dt.roc }, { ...V2, points: c.rf.roc }]}
            xDomain={[0, 1]} yDomain={[0, 1]} xTicks={5} yTicks={5}
            xFmt={(x) => `${Math.round(x * 100)}%`} yFmt={(y) => `${Math.round(y * 100)}%`}
            xLabel="Good farmers wrongly flagged" yLabel="Defaulters caught" />
        </section>
      </div>

      <section className="card">
        <div className="card-head"><h3>Scorecard</h3><span className="muted small">test set: {m.metrics.test_rows.toLocaleString('en-IN')} farmers · default rate {pc(m.metrics.default_rate)}</span></div>
        <Scorecard c={c} />
        <p className="muted small" style={{ marginTop: 10 }}>
          * Best possible = scoring with the hidden formula that generated this synthetic data. No model can beat it, because whether a
          farmer defaults is partly luck. Out-of-bag check (each tree tested on farmers it never saw): {pc(c.rf.oob_score)} accuracy.
        </p>
        <div className="err-grid">
          <div className="err"><div className="muted small">Defaulters the model missed</div><div><span className="hl-old">{c.dt.defaults_missed}</span> → <b>{c.rf.defaults_missed}</b></div><div className="small c-ok">−{c.dt.defaults_missed - c.rf.defaults_missed} risky loans waved through</div></div>
          <div className="err"><div className="muted small">Good farmers wrongly flagged</div><div><span className="hl-old">{c.dt.false_alarms}</span> → <b>{c.rf.false_alarms}</b></div><div className="small c-bad">+{c.rf.false_alarms - c.dt.false_alarms}: the trade-off; a flag means "review first", not "reject"</div></div>
        </div>
      </section>

      <section className="card">
        <div className="card-head"><h3>Try it: what-if simulator</h3><span className="muted small">change a farmer's profile and watch both models respond</span></div>
        <Simulator />
      </section>

      <div className="grid-2">
        <section className="card">
          <h3>What the forest looks at</h3>
          <p className="muted small">Feature importance: how much each feature reduces uncertainty, averaged over {m.n_estimators} trees.</p>
          <div className="imp-list">
            {rfImp.map(([k, w]) => (
              <div key={k} className="imp-row" title={`v2 ${(w * 100).toFixed(1)}% · v1 ${((m.dt_feature_importance?.[k] ?? 0) * 100).toFixed(1)}%`}>
                <span>{label[k]}</span>
                <span className="imp-bar"><span style={{ width: `${(w / rfImp[0][1]) * 100}%` }} /></span>
                <b>{(w * 100).toFixed(1)}%</b>
              </div>
            ))}
          </div>
          <p className="muted small">The old tree used only {Object.values(m.dt_feature_importance || {}).filter((x) => x > 0).length} of 11 features; the forest uses all 11.</p>
        </section>
        <section className="card">
          <h3>How a score is made</h3>
          <ol className="steps-explain">
            <li>The farmer's rows in <span className="mono">land_holding</span>, <span className="mono">livestock_holding</span>, <span className="mono">existing_loan</span> and <span className="mono">farmer</span> become 11 features (e.g. collateral cover = (owned acres × ₹{m.land_value_per_acre.toLocaleString('en-IN')} + livestock) ÷ loan).</li>
            <li>Each of the {m.n_estimators} trees (depth ≤ {m.max_depth}, ≥ {m.min_samples_leaf} farmers per leaf) sends the farmer to one leaf and reads that leaf's share of past defaulters.</li>
            <li>The score is the <b>average across all trees</b>, on a 0–100 scale. Low &lt; {m.bands.Medium} ≤ Medium &lt; {m.bands.High} ≤ High.</li>
            <li>To stay explainable, every question a tree asks is credited to its feature. The credits add up exactly to the score, and the top reasons are saved in <span className="mono">risk_assessment.decision_path</span> for the bank and government.</li>
          </ol>
          <div className="callout">Trade-off we accepted: 100 trees can't be read like one flowchart. Reason codes keep each decision explainable to the officer and the farmer, which matters more than showing every tree.</div>
        </section>
      </div>

      <section className="card">
        <div className="card-head"><h3>Inside the forest</h3><span className="muted small">click a question to expand</span></div>
        <TreeExplorer m={m} />
      </section>
    </div>
  );
}
