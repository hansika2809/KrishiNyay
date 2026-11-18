// Decision-tree risk model. The tree is trained offline in Python
// (scikit-learn, ml/generate_and_train.py) and exported to model.json.
// Scoring = walk from the root, at each node compare one feature with the
// learned threshold, go left (<=) or right (>), until a leaf. The leaf's
// share of defaulters in training data becomes the 0-100 risk score.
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

export function predict(features) {
  const { nodes, features: feats, bands } = MODEL;
  let i = 0;
  const path = [];
  while (nodes[i].feature !== -1) {
    const n = nodes[i];
    const fd = feats[n.feature];
    const v = features[fd.key];
    const left = v <= n.threshold;
    path.push({
      feature: fd.key, label: fd.label, value: Math.round(v * 10000) / 10000,
      op: left ? '<=' : '>', threshold: n.threshold,
      text: `${fd.label} ${left ? '≤' : '>'} ${fmtFeature(n.threshold, fd.unit)} (applicant: ${fmtFeature(v, fd.unit)})`,
    });
    i = left ? n.left : n.right;
  }
  const score = Math.round(nodes[i].p_default * 100);
  const band = score >= bands.High ? 'High' : score >= bands.Medium ? 'Medium' : 'Low';
  return { score, band, path, leaf: i, samples: nodes[i].samples };
}

export function unitOf(key) {
  return MODEL.features.find((f) => f.key === key)?.unit;
}
