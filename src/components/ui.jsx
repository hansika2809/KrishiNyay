import { useEffect } from 'react';

export function RiskBadge({ score, band, big = false }) {
  const cls = band === 'High' ? 'risk-high' : band === 'Medium' ? 'risk-med' : 'risk-low';
  return (
    <span className={`risk ${cls} ${big ? 'risk-big' : ''}`} title={`Random Forest risk score ${score}/100`}>
      <b>{score}</b>
      <span>{band}</span>
    </span>
  );
}

export function StatusPill({ status }) {
  const label = status === 'Approved' ? 'Accepted' : status;
  return <span className={`pill pill-${status.toLowerCase()}`}>{label}</span>;
}

export function Tone({ tone, children }) {
  return <span className={`tone tone-${tone}`}>{children}</span>;
}

export function Kpi({ label, value, sub, tone }) {
  return (
    <div className={`kpi ${tone ? 'kpi-' + tone : ''}`}>
      <div className="kpi-label">{label}</div>
      <div className="kpi-value">{value}</div>
      {sub && <div className="kpi-sub">{sub}</div>}
    </div>
  );
}

export function Tabs({ tabs, value, onChange }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map((t) => (
        <button key={t.key} role="tab" aria-selected={value === t.key}
          className={`tab ${value === t.key ? 'active' : ''} ${t.tone ? 'tab-' + t.tone : ''}`}
          onClick={() => onChange(t.key)}>
          {t.label}
          {t.count != null && <span className="tab-count">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function Drawer({ open, onClose, children, title }) {
  useEffect(() => {
    if (!open) return undefined;
    const k = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="drawer-wrap" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="drawer" role="dialog" aria-label={title}>
        <div className="drawer-head">
          <span>{title}</span>
          <button className="btn ghost sm" onClick={onClose} aria-label="Close">✕ Close</button>
        </div>
        <div className="drawer-body">{children}</div>
      </aside>
    </div>
  );
}

export function Bar({ value, tone = 'brand', label }) {
  return (
    <div className="bar" title={label}>
      <div className={`bar-fill bar-${tone}`} style={{ width: `${Math.max(0, Math.min(100, value ?? 0))}%` }} />
    </div>
  );
}

export function Empty({ children }) {
  return <div className="empty">{children}</div>;
}

export function Section({ title, right, children, className = '' }) {
  return (
    <section className={`card ${className}`}>
      {(title || right) && (
        <div className="card-head">
          <h3>{title}</h3>
          {right}
        </div>
      )}
      {children}
    </section>
  );
}
