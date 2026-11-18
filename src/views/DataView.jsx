import { useMemo, useState } from 'react';
import { query, rawExec, exportFile, resetDb } from '../db.js';
import { getModel, fmtFeature } from '../model.js';
import { useDbVersion } from '../util.js';
import { Section, Tabs, Bar } from '../components/ui.jsx';

const TABLE_NOTES = {
  region: 'Master: UP districts', bank: 'Master: banks', branch: 'Bank branch in a district (bank 1—N branch, region 1—N branch)',
  officer: 'Bank employee who records decisions', scheme: 'Government loan scheme (guarantee %, deadline)',
  animal_type: 'Lookup: animal valuation (2NF split)', crop: 'Lookup: crop season (2NF split)',
  farmer: 'Applicant (one row per farmer)', land_holding: '1NF: one row per land plot',
  livestock_holding: 'Composite PK (farmer_id, animal_type_id)', existing_loan: '1NF: one row per existing loan',
  loan_application: 'One row per application', application_crop: 'Composite PK (application_id, crop_id)',
  risk_assessment: 'Decision-tree output, 1:1 with application', loan_decision: 'Bank decision + reason, 1:0..1 with application',
  govt_notice: 'Government prompt to bank', app_meta: 'App settings',
};

function ResultTable({ columns, values, max = 200 }) {
  return (
    <div className="tbl-wrap scroll">
      <table className="tbl mono">
        <thead><tr>{columns.map((c) => <th key={c}>{c}</th>)}</tr></thead>
        <tbody>
          {values.slice(0, max).map((r, i) => (
            <tr key={i}>{r.map((v, j) => {
              const s = v == null ? 'NULL' : String(v);
              return <td key={j} className={v == null ? 'muted' : ''} title={s}>{s.startsWith('data:image') ? '[photo]' : s.length > 80 ? s.slice(0, 80) + '…' : s}</td>;
            })}</tr>
          ))}
        </tbody>
      </table>
      {values.length > max && <div className="muted small pad">Showing {max} of {values.length} rows</div>}
    </div>
  );
}

function SchemaTab() {
  const v = useDbVersion();
  const tables = useMemo(() => query("SELECT name FROM sqlite_master WHERE type='table' ORDER BY rowid").map((t) => {
    const cols = query(`PRAGMA table_info(${t.name})`);
    const fks = query(`PRAGMA foreign_key_list(${t.name})`);
    const n = query(`SELECT COUNT(*) AS n FROM ${t.name}`)[0].n;
    return { name: t.name, cols, fks, n };
  }), [v]);
  const [sel, setSel] = useState('farmer');
  const t = tables.find((x) => x.name === sel);
  const data = useMemo(() => rawExec(`SELECT * FROM ${sel} LIMIT 100`)[0], [sel, v]);
  return (
    <div className="schema">
      <div className="schema-list">
        {tables.map((x) => (
          <button key={x.name} className={x.name === sel ? 'on' : ''} onClick={() => setSel(x.name)}>
            <span className="mono">{x.name}</span><span className="muted small">{x.n.toLocaleString('en-IN')}</span>
          </button>
        ))}
      </div>
      <div className="schema-main">
        <div className="row-between"><h3 className="mono">{t.name}</h3><span className="muted small">{TABLE_NOTES[t.name]}</span></div>
        <div className="col-chips">
          {t.cols.map((c) => {
            const fk = t.fks.find((f) => f.from === c.name);
            return (
              <div key={c.name} className={`col-chip ${c.pk ? 'pk' : ''} ${fk ? 'fk' : ''}`}>
                <b className="mono">{c.name}</b>
                <span>{c.type}{c.notnull ? ' · NOT NULL' : ''}</span>
                {c.pk ? <em>PK{t.cols.filter((x) => x.pk).length > 1 ? ` (${c.pk})` : ''}</em> : null}
                {fk && <em>FK → {fk.table}.{fk.to}</em>}
              </div>
            );
          })}
        </div>
        {data ? <ResultTable columns={data.columns} values={data.values} /> : <div className="muted">Empty table</div>}
      </div>
    </div>
  );
}

function NormalTab() {
  const v = useDbVersion();
  const fid = useMemo(() => query(`SELECT f.farmer_id FROM farmer f WHERE
      (SELECT COUNT(*) FROM land_holding l WHERE l.farmer_id=f.farmer_id) >= 2 AND
      (SELECT COUNT(*) FROM livestock_holding h WHERE h.farmer_id=f.farmer_id) >= 2 LIMIT 1`)[0]?.farmer_id, [v]);
  const unf = useMemo(() => rawExec(`SELECT f.farmer_id, f.full_name, f.village,
      (SELECT GROUP_CONCAT(khasra_no || ' (' || area_acres || ' ac, ' || ownership || ')', '; ') FROM land_holding WHERE farmer_id=f.farmer_id) AS land_plots,
      (SELECT GROUP_CONCAT(h.head_count || ' ' || t.animal_name, ', ') FROM livestock_holding h JOIN animal_type t USING(animal_type_id) WHERE h.farmer_id=f.farmer_id) AS livestock
      FROM farmer f WHERE f.farmer_id=${Number(fid)}`)[0], [fid, v]);
  const nf1 = useMemo(() => rawExec(`SELECT h.farmer_id, h.animal_type_id, t.animal_name, h.head_count, t.unit_value
      FROM livestock_holding h JOIN animal_type t USING(animal_type_id) WHERE h.farmer_id=${Number(fid)}
      UNION ALL SELECT h.farmer_id, h.animal_type_id, t.animal_name, h.head_count, t.unit_value
      FROM livestock_holding h JOIN animal_type t USING(animal_type_id) WHERE h.animal_type_id IN (SELECT animal_type_id FROM livestock_holding WHERE farmer_id=${Number(fid)}) AND h.farmer_id <> ${Number(fid)}
      LIMIT 6`)[0], [fid, v]);
  const lh = useMemo(() => rawExec(`SELECT farmer_id, animal_type_id, head_count FROM livestock_holding WHERE farmer_id=${Number(fid)}`)[0], [fid, v]);
  const at = useMemo(() => rawExec('SELECT * FROM animal_type')[0], [v]);
  const land = useMemo(() => rawExec(`SELECT land_id, farmer_id, khasra_no, area_acres, ownership, irrigation FROM land_holding WHERE farmer_id=${Number(fid)}`)[0], [fid, v]);
  if (!fid) return null;
  return (
    <div className="normal">
      <div className="nf-step">
        <div className="nf-tag bad">Unnormalised (paper form)</div>
        <p>A paper form puts everything about a farmer in one record. The <b>land plots</b> and <b>livestock</b> cells hold <i>lists</i>, which cannot be searched, counted or validated reliably.</p>
        <ResultTable columns={unf.columns} values={unf.values} />
      </div>
      <div className="nf-step">
        <div className="nf-tag warn">1NF: atomic values, one row per fact</div>
        <p>Each repeating group moves to its own table with one value per cell. One row per land plot, keyed by <span className="mono">land_id</span> (and unique on <span className="mono">farmer_id, khasra_no</span>):</p>
        <ResultTable columns={land.columns} values={land.values} />
        <p>Livestock in 1NF with key <span className="mono">(farmer_id, animal_type_id)</span>. But <span className="mono">animal_name</span> and <span className="mono">unit_value</span> depend only on <span className="mono">animal_type_id</span> (<b>part</b> of the key), so they repeat for every farmer who owns that animal. This is a <b>partial dependency</b>, and it violates 2NF.</p>
        <ResultTable columns={nf1.columns} values={nf1.values} />
      </div>
      <div className="nf-step">
        <div className="nf-tag ok">2NF: remove partial dependencies</div>
        <p>Split the table. <span className="mono">livestock_holding</span> keeps only what depends on the <b>whole</b> key (head_count). <span className="mono">animal_type</span> stores each animal’s value <b>once</b>, so changing the valuation of a buffalo updates one row instead of hundreds.</p>
        <div className="grid-2">
          <div><div className="mono small muted">livestock_holding (PK farmer_id + animal_type_id)</div><ResultTable columns={lh.columns} values={lh.values} /></div>
          <div><div className="mono small muted">animal_type (PK animal_type_id)</div><ResultTable columns={at.columns} values={at.values} /></div>
        </div>
        <p className="muted small">Same pattern: <span className="mono">application_crop(application_id, crop_id, area_acres)</span> + <span className="mono">crop(crop_id, crop_name, season)</span>. And 3NF: <span className="mono">bank_name</span> lives in <span className="mono">bank</span>, not <span className="mono">branch</span>. Derived values (farmer category, application status) are computed in views <span className="mono">v_farmer_profile</span> and <span className="mono">v_application</span>.</p>
      </div>
    </div>
  );
}

const EXAMPLES = [
  ['Approval rate of high-risk farmers by bank', `SELECT b.short_name AS bank,
       COUNT(*) AS high_risk_decided,
       SUM(a.status = 'Approved') AS approved,
       ROUND(100.0 * SUM(a.status = 'Approved') / COUNT(*), 1) AS approval_pct
  FROM v_application a JOIN bank b ON b.bank_id = a.bank_id
 WHERE a.risk_band = 'High' AND a.status <> 'Pending'
 GROUP BY b.bank_id ORDER BY approval_pct;`],
  ['Pending applications past deadline', `SELECT a.application_id, f.full_name, r.region_name, b.short_name AS bank,
       a.deadline, julianday('now') - julianday(a.deadline) AS days_overdue, a.risk_band
  FROM v_application a
  JOIN farmer f ON f.farmer_id = a.farmer_id
  JOIN region r ON r.region_id = a.region_id
  JOIN bank b   ON b.bank_id   = a.bank_id
 WHERE a.status = 'Pending' AND a.deadline < date('now')
 ORDER BY days_overdue DESC;`],
  ['Rejections citing collateral under guaranteed schemes', `SELECT a.application_id, b.short_name AS bank, s.scheme_code, s.govt_guarantee_pct,
       a.risk_band, d.reason
  FROM loan_decision d
  JOIN loan_application la ON la.application_id = d.application_id
  JOIN v_application a     ON a.application_id = d.application_id
  JOIN scheme s            ON s.scheme_id = la.scheme_id
  JOIN bank b              ON b.bank_id = a.bank_id
 WHERE d.decision = 'Rejected' AND s.govt_guarantee_pct >= 50
   AND (d.reason LIKE '%collateral%' OR d.reason LIKE '%assets%');`],
  ['Farmer asset profile (joins across 1NF/2NF tables)', `SELECT f.farmer_id, f.full_name, v.farmer_category, v.total_land_acres,
       (SELECT SUM(h.head_count * t.unit_value)
          FROM livestock_holding h JOIN animal_type t USING (animal_type_id)
         WHERE h.farmer_id = f.farmer_id) AS livestock_value,
       r.risk_score, r.risk_band
  FROM farmer f
  JOIN v_farmer_profile v ON v.farmer_id = f.farmer_id
  JOIN loan_application la ON la.farmer_id = f.farmer_id
  JOIN risk_assessment r   ON r.application_id = la.application_id
 ORDER BY r.risk_score DESC LIMIT 25;`],
  ['Average decision time by bank vs deadline', `SELECT b.short_name AS bank,
       ROUND(AVG(julianday(d.decided_on) - julianday(la.applied_on)), 1) AS avg_days,
       SUM(d.decided_on > la.deadline) AS decided_late
  FROM loan_decision d
  JOIN loan_application la ON la.application_id = d.application_id
  JOIN branch br ON br.branch_id = la.branch_id
  JOIN bank b    ON b.bank_id = br.bank_id
 GROUP BY b.bank_id ORDER BY avg_days DESC;`],
];

function ConsoleTab() {
  const [sql, setSql] = useState(EXAMPLES[0][1]);
  const [res, setRes] = useState(null);
  const [err, setErr] = useState('');
  function exec() {
    setErr('');
    if (!/^\s*(select|with|pragma|explain)\b/i.test(sql)) { setErr('Console is read-only: use SELECT / WITH / PRAGMA / EXPLAIN.'); setRes(null); return; }
    try { setRes(rawExec(sql)); } catch (e) { setErr(e.message); setRes(null); }
  }
  return (
    <div>
      <div className="chips">{EXAMPLES.map(([t, q]) => <button key={t} className="chip" onClick={() => { setSql(q); setRes(null); }}>{t}</button>)}</div>
      <textarea className="sql" rows={9} value={sql} onChange={(e) => setSql(e.target.value)} spellCheck={false}
        onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') exec(); }} />
      <div className="row-end"><span className="muted small">Ctrl + Enter to run</span><button className="btn primary" onClick={exec}>▶ Run query</button></div>
      {err && <div className="callout bad mono">{err}</div>}
      {res && (res.length ? res.map((r, i) => <ResultTable key={i} columns={r.columns} values={r.values} />) : <div className="muted">No rows.</div>)}
    </div>
  );
}

function TreeNode({ m, id, depth = 0 }) {
  const n = m.nodes[id];
  const [open, setOpen] = useState(depth < 2);
  const score = Math.round(n.p_default * 100);
  const band = score >= m.bands.High ? 'High' : score >= m.bands.Medium ? 'Medium' : 'Low';
  if (n.feature === -1) {
    return <div className={`tleaf risk-${band === 'High' ? 'high' : band === 'Medium' ? 'med' : 'low'}`}>Leaf · risk <b>{score}</b> ({band}) · {n.samples} farmers</div>;
  }
  const f = m.features[n.feature];
  return (
    <div className="tnode">
      <button className="tq" onClick={() => setOpen(!open)}>
        <span>{open ? '▾' : '▸'}</span> {f.label} ≤ <b>{fmtFeature(n.threshold, f.unit)}</b>?
        <span className="muted small"> · {n.samples} farmers · gini {n.gini}</span>
      </button>
      {open && (
        <div className="tkids">
          <div><span className="tlabel yes">Yes</span><TreeNode m={m} id={n.left} depth={depth + 1} /></div>
          <div><span className="tlabel no">No</span><TreeNode m={m} id={n.right} depth={depth + 1} /></div>
        </div>
      )}
    </div>
  );
}

function ModelTab() {
  const m = getModel();
  const imp = Object.entries(m.feature_importance).sort((a, b) => b[1] - a[1]);
  return (
    <div>
      <div className="kpis">
        <div className="kpi"><div className="kpi-label">Algorithm</div><div className="kpi-value sm">CART decision tree</div><div className="kpi-sub">Gini impurity · depth {m.max_depth}</div></div>
        <div className="kpi kpi-ok"><div className="kpi-label">Test accuracy</div><div className="kpi-value">{(m.metrics.accuracy * 100).toFixed(1)}%</div><div className="kpi-sub">{m.metrics.test_rows} held-out farmers</div></div>
        <div className="kpi kpi-brand"><div className="kpi-label">ROC-AUC</div><div className="kpi-value">{m.metrics.roc_auc.toFixed(3)}</div><div className="kpi-sub">ranking quality</div></div>
        <div className="kpi"><div className="kpi-label">Risk bands</div><div className="kpi-value sm">Low &lt;{m.bands.Medium} · High ≥{m.bands.High}</div><div className="kpi-sub">score = % defaulters in leaf</div></div>
      </div>
      <div className="grid-2">
        <div className="panel">
          <h4>Feature importance</h4>
          {imp.map(([k, w]) => (
            <div key={k} className="imp"><span>{m.features.find((f) => f.key === k).label}</span><Bar value={w * 100} /><b>{(w * 100).toFixed(1)}%</b></div>
          ))}
        </div>
        <div className="panel">
          <h4>How a score is produced</h4>
          <ol className="steps-explain">
            <li>Farmer’s rows are read from <span className="mono">land_holding</span>, <span className="mono">livestock_holding</span>, <span className="mono">existing_loan</span> and <span className="mono">farmer</span>.</li>
            <li>11 features are computed, e.g. collateral cover = (owned acres × ₹{m.land_value_per_acre.toLocaleString('en-IN')} + livestock value) ÷ loan.</li>
            <li>Starting at the root, each node asks one yes/no question and the farmer moves left or right.</li>
            <li>At the leaf, the share of training farmers who defaulted becomes the 0–100 risk score.</li>
            <li>The path is saved in <span className="mono">risk_assessment.decision_path</span> so bank and government can see <i>why</i>.</li>
          </ol>
        </div>
      </div>
      <div className="panel">
        <h4>The trained tree <span className="muted small">(click a question to expand)</span></h4>
        <div className="tree"><TreeNode m={m} id={0} /></div>
      </div>
    </div>
  );
}

export default function DataView() {
  const [tab, setTab] = useState('normal');
  function download() {
    const blob = new Blob([exportFile()], { type: 'application/x-sqlite3' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'krishinyay.sqlite';
    a.click();
  }
  return (
    <div>
      <div className="page-head">
        <div>
          <div className="eyebrow">Under the hood</div>
          <h1>Database & Risk Model</h1>
          <p className="muted">A normalised relational database (17 tables, 2 views) running as real SQLite in your browser, plus the decision tree that scores every application.</p>
        </div>
        <div className="row-gap">
          <button className="btn ghost sm" onClick={download}>⬇ Download .sqlite</button>
          <button className="btn ghost sm" onClick={() => { if (window.confirm('Reset all demo data? Your new applications and decisions will be removed.')) resetDb(); }}>↺ Reset demo data</button>
        </div>
      </div>
      <Tabs value={tab} onChange={setTab} tabs={[
        { key: 'normal', label: '1NF → 2NF walkthrough' }, { key: 'schema', label: 'Tables & keys' },
        { key: 'sql', label: 'SQL console' }, { key: 'model', label: 'Decision tree' },
      ]} />
      <Section>
        {tab === 'normal' && <NormalTab />}
        {tab === 'schema' && <SchemaTab />}
        {tab === 'sql' && <ConsoleTab />}
        {tab === 'model' && <ModelTab />}
      </Section>
    </div>
  );
}
