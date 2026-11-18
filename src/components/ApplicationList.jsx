import { useMemo, useState } from 'react';
import Avatar from './Avatar.jsx';
import { RiskBadge, Tone, Empty } from './ui.jsx';
import { inr, fmtDate, deadlineInfo } from '../util.js';

const SORTS = {
  risk_desc: { label: 'Risk score: high → low', fn: (a, b) => b.risk_score - a.risk_score || a.deadline.localeCompare(b.deadline) },
  risk_asc: { label: 'Risk score: low → high', fn: (a, b) => a.risk_score - b.risk_score || a.deadline.localeCompare(b.deadline) },
  deadline: { label: 'Deadline: earliest first', fn: (a, b) => a.deadline.localeCompare(b.deadline) },
  newest: { label: 'Newest application first', fn: (a, b) => b.applied_on.localeCompare(a.applied_on) },
  amount: { label: 'Amount: high → low', fn: (a, b) => b.amount_requested - a.amount_requested },
};

export default function ApplicationList({ rows, status, onSelect, selectedId, showBranch = true, defaultSort = 'risk_desc' }) {
  const [sort, setSort] = useState(defaultSort);
  const [q, setQ] = useState('');
  const [band, setBand] = useState('All');

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return rows
      .filter((r) => band === 'All' || r.risk_band === band)
      .filter((r) => !needle || r.full_name.toLowerCase().includes(needle) || r.village.toLowerCase().includes(needle)
        || String(r.application_id).includes(needle))
      .sort(SORTS[sort].fn);
  }, [rows, sort, q, band]);

  return (
    <div>
      <div className="toolbar">
        <label className="field-inline">
          <span>Sort</span>
          <select value={sort} onChange={(e) => setSort(e.target.value)}>
            {Object.entries(SORTS).map(([k, s]) => <option key={k} value={k}>{s.label}</option>)}
          </select>
        </label>
        <div className="seg">
          {['All', 'High', 'Medium', 'Low'].map((b) => (
            <button key={b} className={band === b ? 'on' : ''} onClick={() => setBand(b)}>{b === 'All' ? 'All risk' : b}</button>
          ))}
        </div>
        <input className="search" placeholder="Search farmer, village or ID…" value={q} onChange={(e) => setQ(e.target.value)} />
        <span className="muted small">{list.length} farmer{list.length === 1 ? '' : 's'}</span>
      </div>

      {list.length === 0 ? <Empty>No applications here.</Empty> : (
        <div className="app-list">
          {list.map((r) => {
            const dl = deadlineInfo(r);
            return (
              <button key={r.application_id} className={`app-row ${selectedId === r.application_id ? 'sel' : ''} ${dl.overdue ? 'overdue' : ''}`}
                onClick={() => onSelect(r.application_id)}>
                <Avatar id={r.farmer_id} gender={r.gender} photo={r.photo} size={42} />
                <div className="app-main">
                  <div className="app-name">{r.full_name}</div>
                  <div className="muted small">
                    {r.village}{showBranch && <> · {r.branch_name}</>} · #{r.application_id}
                  </div>
                </div>
                <div className="app-col hide-sm">
                  <div className="small muted">{r.scheme_code}</div>
                  <div className="num">{inr(status === 'Approved' ? r.sanctioned_amount : r.amount_requested)}</div>
                </div>
                <div className="app-col hide-sm">
                  <div className="small muted">{status === 'Pending' ? 'Applied' : 'Decided'}</div>
                  <div className="small">{fmtDate(status === 'Pending' ? r.applied_on : r.decided_on)}</div>
                </div>
                <div className="app-col app-dl">
                  <Tone tone={dl.tone}>{dl.label}</Tone>
                  {r.notices > 0 && <span className="notice-tag" title="Government notice sent">🔔 {r.notices}</span>}
                </div>
                <RiskBadge score={r.risk_score} band={r.risk_band} />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
