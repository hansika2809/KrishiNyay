// "Why this score": the Random Forest score split into reasons.
// Average applicant starts at `base`; each reason pushes the score up (red) or down (green).
import { fmtFeature, unitOf } from '../model.js';

export default function Reasons({ explain, score, compact = false }) {
  if (!explain || !explain.drivers) return <div className="muted small">No explanation stored for this application.</div>;
  const { base, drivers } = explain;
  const shown = drivers.slice(0, compact ? 4 : 6);
  const other = Math.round((score - base - shown.reduce((s, d) => s + d.contrib, 0)) * 10) / 10;
  const max = Math.max(8, ...shown.map((d) => Math.abs(d.contrib)));
  return (
    <div className="reasons">
      <div className="rs-row rs-base">
        <span className="rs-label">Average applicant</span>
        <span className="rs-bar" />
        <span className="rs-num">{base.toFixed(0)}</span>
      </div>
      {shown.map((d) => {
        const up = d.contrib > 0;
        const w = (Math.abs(d.contrib) / max) * 50;
        return (
          <div className="rs-row" key={d.feature} title={`${d.label}: ${fmtFeature(d.value, unitOf(d.feature))}`}>
            <span className="rs-label">
              {d.label}
              <small>applicant: {fmtFeature(d.value, unitOf(d.feature))}</small>
            </span>
            <span className="rs-bar">
              <span className="rs-mid" />
              <span className={`rs-fill ${up ? 'up' : 'down'}`}
                style={up ? { left: '50%', width: `${w}%` } : { right: '50%', width: `${w}%` }} />
            </span>
            <span className={`rs-num ${up ? 'c-bad' : 'c-ok'}`}>{up ? '+' : '−'}{Math.abs(d.contrib).toFixed(1)}</span>
          </div>
        );
      })}
      {Math.abs(other) >= 0.5 && (
        <div className="rs-row rs-other">
          <span className="rs-label">All other factors</span>
          <span className="rs-bar" />
          <span className="rs-num">{other > 0 ? '+' : '−'}{Math.abs(other).toFixed(1)}</span>
        </div>
      )}
      <div className="rs-row rs-total">
        <span className="rs-label">Risk score (average of 100 trees)</span>
        <span className="rs-bar" />
        <span className="rs-num">{score}</span>
      </div>
      {!compact && <div className="rs-legend"><span><i className="sw up" />raises risk</span><span><i className="sw down" />lowers risk</span><span className="muted">points on a 0–100 scale</span></div>}
    </div>
  );
}
