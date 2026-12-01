// Random Forest risk model. 100 trees are trained offline in Python
// (scikit-learn, ml/generate_and_train_rf.py) and exported to model.json in a
// compact columnar form: per tree f=feature (-1 = leaf), t=threshold, l/r=children,
// p=share of defaulters at that node. Scoring runs fully in the browser.
import { one } from './db.js';
import { inr } from './util.js';

let MODEL = null;
export async function loadModel() {
  MODEL = await fetch('/data/model.json').then((r) => r.json());
  return MODEL;
}
export const getModel = () => MODEL;

// Feature engineering from the normalised tables (must mirror the Python code).
export function computeFeatures(farmerId, amount) {
  const land = one(
    `SELECT COALESCE(SUM(area_acres),0) AS total,
            COALESCE(SUM(CASE WHEN ownership='Owned' THEN area_acres END),0) AS owned,
            COALESCE(SUM(CASE WHEN irrigation<>'Rainfed' THEN area_acres END),0) AS irrigated
       FROM land_holding WHERE farmer_id=:farmer_id`, { ':farmer_id': farmerId });
  const lv = one(
    `SELECT COALESCE(SUM(h.head_count * t.unit_value),0) AS v
       FROM livestock_holding h JOIN animal_type t ON t.animal_type_id = h.animal_type_id
      WHERE h.farmer_id=:farmer_id`, { ':farmer_id': farmerId });
  const ex = one(
    `SELECT COALESCE(SUM(outstanding_amount),0) AS out, COALESCE(MAX(overdue_months),0) AS od
       FROM existing_loan WHERE farmer_id=:farmer_id`, { ':farmer_id': farmerId });
  const f = one('SELECT annual_income, family_size FROM farmer WHERE farmer_id=:farmer_id', { ':farmer_id': farmerId });
  const inc = Math.max(f.annual_income, 1);
  return {
    total_land_acres: land.total,
    owned_land_acres: land.owned,
    irrigated_share: land.total ? land.irrigated / land.total : 0,
    livestock_value: lv.v,
    annual_income: f.annual_income,
    existing_outstanding: ex.out,
    max_overdue_months: ex.od,
    loan_to_income: amount / inc,
    debt_to_income: ex.out / inc,
    collateral_cover: (land.owned * MODEL.land_value_per_acre + lv.v) / amount,
    family_size: f.family_size,
  };
}

export function fmtFeature(v, unit) {
  switch (unit) {
    case 'inr': return inr(v);
    case 'pct': return `${Math.round(v * 100)}%`;
    case 'x': return `${Number(v).toFixed(2)}×`;
    case 'acres': return `${Number(v).toFixed(2)} acres`;
    case 'months': return `${Number(v).toFixed(1)} months`;
    default: return Number(v).toFixed(1);
  }
}

// Score = average over all trees of the default-share in the leaf the farmer lands in
// (identical to scikit-learn predict_proba). The score is also split into reasons:
// each time a tree asks about a feature, the change in default-share from parent to
// child is credited to that feature. base + sum(reasons) == score, so reasons add up.
export function predict(features) {
  const { trees, features: feats, bands } = MODEL;
  const x = feats.map((fd) => features[fd.key]);
  const contrib = new Array(feats.length).fill(0);
  let total = 0, base = 0;
  for (const t of trees) {
    let i = 0;
    base += t.p[0];
    while (t.f[i] !== -1) {
      const k = t.f[i];
      const j = x[k] <= t.t[i] ? t.l[i] : t.r[i];
      contrib[k] += t.p[j] - t.p[i];
      i = j;
    }
    total += t.p[i];
  }
  const n = trees.length;
  const prob = total / n;
  const score = Math.round(prob * 100);
  const band = score >= bands.High ? 'High' : score >= bands.Medium ? 'Medium' : 'Low';
  const drivers = feats
    .map((fd, k) => ({ feature: fd.key, label: fd.label, value: Math.round(x[k] * 10000) / 10000,
      contrib: Math.round((contrib[k] / n) * 1000) / 10 }))
    .sort((a, b) => Math.abs(b.contrib) - Math.abs(a.contrib));
  const explain = { kind: 'rf', base: Math.round((base / n) * 1000) / 10, drivers: drivers.slice(0, 6) };
  return { score, band, prob, explain, allDrivers: drivers };
}

// Plain-language sentence for one reason, used on bank / govt / farmer screens.
export function driverText(d) {
  const up = d.contrib > 0;
  const unit = unitOf(d.feature);
  return `${d.label} is ${fmtFeature(d.value, unit)}, ${up ? 'raising' : 'lowering'} risk by ${Math.abs(d.contrib).toFixed(1)} pts`;
}

export function unitOf(key) {
  return MODEL.features.find((f) => f.key === key)?.unit;
}

