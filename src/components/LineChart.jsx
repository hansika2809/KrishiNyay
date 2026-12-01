// Small SVG line chart with a hover crosshair + tooltip. One y-axis, thin 2px lines,
// legend always shown, last point direct-labelled. Used on the Risk Model page.
import { useRef, useState } from 'react';

export default function LineChart({
  series, xDomain, yDomain, xFmt = (v) => v, yFmt = (v) => v, xLabel, yLabel,
  height = 240, xTicks = 5, yTicks = 4, diagonal = false, ariaLabel,
}) {
  const W = 560, H = height, m = { t: 14, r: 64, b: 38, l: 50 };
  const iw = W - m.l - m.r, ih = H - m.t - m.b;
  const sx = (x) => m.l + ((x - xDomain[0]) / (xDomain[1] - xDomain[0])) * iw;
  const sy = (y) => m.t + ih - ((y - yDomain[0]) / (yDomain[1] - yDomain[0])) * ih;
  const [hx, setHx] = useState(null);
  const ref = useRef(null);

  function onMove(e) {
    const r = ref.current.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    const x = xDomain[0] + ((px - m.l) / iw) * (xDomain[1] - xDomain[0]);
    setHx(Math.max(xDomain[0], Math.min(xDomain[1], x)));
  }
  const nearest = (pts, x) => pts.reduce((b, p) => (Math.abs(p[0] - x) < Math.abs(b[0] - x) ? p : b), pts[0]);
  const hover = hx == null ? null : series.map((s) => ({ ...s, p: nearest(s.points, hx) }));
  // End-of-line labels: nudge apart so they never overlap when the lines converge.
  const labelY = (() => {
    const ys = series.map((s, i) => ({ i, y: sy(s.points[s.points.length - 1][1]) })).sort((a, b) => a.y - b.y);
    for (let k = 1; k < ys.length; k++) if (ys[k].y - ys[k - 1].y < 14) ys[k].y = ys[k - 1].y + 14;
    const out = [];
    ys.forEach((o) => { out[o.i] = o.y; });
    return out;
  })();
  const tick = (d, n) => Array.from({ length: n + 1 }, (_, i) => d[0] + ((d[1] - d[0]) * i) / n);

  return (
    <div className="lchart">
      <div className="lchart-legend">
        {series.map((s) => (
          <span key={s.name}><i style={{ background: s.color, opacity: s.dashed ? 0.85 : 1 }} className={s.dashed ? 'dash' : ''} />{s.name}</span>
        ))}
      </div>
      <div className="lchart-wrap">
        <svg ref={ref} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={ariaLabel}
          onMouseMove={onMove} onMouseLeave={() => setHx(null)}>
          {tick(yDomain, yTicks).map((y) => (
            <g key={y}>
              <line x1={m.l} x2={m.l + iw} y1={sy(y)} y2={sy(y)} className="grid" />
              <text x={m.l - 8} y={sy(y) + 4} textAnchor="end" className="axis">{yFmt(y)}</text>
            </g>
          ))}
          {tick(xDomain, xTicks).map((x) => (
            <text key={x} x={sx(x)} y={m.t + ih + 18} textAnchor="middle" className="axis">{xFmt(x)}</text>
          ))}
          <line x1={m.l} x2={m.l + iw} y1={m.t + ih} y2={m.t + ih} className="baseline" />
          {xLabel && <text x={m.l + iw / 2} y={H - 4} textAnchor="middle" className="axis-title">{xLabel}</text>}
          {yLabel && <text x={12} y={m.t + ih / 2} textAnchor="middle" className="axis-title" transform={`rotate(-90 12 ${m.t + ih / 2})`}>{yLabel}</text>}
          {diagonal && <line x1={sx(xDomain[0])} y1={sy(yDomain[0])} x2={sx(xDomain[1])} y2={sy(yDomain[1])} className="diag" />}
          {series.map((s, si) => {
            const last = s.points[s.points.length - 1];
            const ly = labelY[si];
            return (
              <g key={s.name}>
                <polyline fill="none" stroke={s.color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round"
                  strokeDasharray={s.dashed ? '6 4' : undefined}
                  points={s.points.map((p) => `${sx(p[0])},${sy(p[1])}`).join(' ')} />
                {s.label !== false && <text x={sx(last[0]) + 6} y={ly + 4} className="direct">{s.short || s.name}</text>}
              </g>
            );
          })}
          {hover && (
            <g>
              <line x1={sx(hover[0].p[0])} x2={sx(hover[0].p[0])} y1={m.t} y2={m.t + ih} className="cross" />
              {hover.map((s) => <circle key={s.name} cx={sx(s.p[0])} cy={sy(s.p[1])} r="4.5" fill={s.color} stroke="#fff" strokeWidth="2" />)}
            </g>
          )}
        </svg>
        {hover && (
          <div className="lchart-tip" style={{ left: `${(sx(hover[0].p[0]) / W) * 100}%` }}>
            <div className="tip-x">{xLabel}: <b>{xFmt(hover[0].p[0])}</b></div>
            {hover.map((s) => (
              <div key={s.name} className="tip-row"><i style={{ background: s.color }} />{s.short || s.name}<b>{yFmt(s.p[1])}</b></div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
