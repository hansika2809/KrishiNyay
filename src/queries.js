// All SQL used by the dashboards lives here so it can be quoted in the report.
import { query, one, run, transaction, commit } from './db.js';
import { computeFeatures, predict, getModel } from './model.js';
import { todayISO, addDays } from './util.js';

export const SQL_APP_LIST = `
SELECT a.application_id, a.status, a.amount_requested, a.applied_on, a.deadline,
       a.decided_on, a.sanctioned_amount, a.reason, a.risk_score, a.risk_band,
       f.farmer_id, f.full_name, f.village, f.gender, f.photo,
       s.scheme_code, s.scheme_name, br.branch_name, br.branch_id,
       (SELECT COUNT(*) FROM govt_notice n WHERE n.application_id = a.application_id) AS notices
  FROM v_application a
  JOIN farmer f  ON f.farmer_id  = a.farmer_id
  JOIN scheme s  ON s.scheme_id  = a.scheme_id
  JOIN branch br ON br.branch_id = a.branch_id`;

export function listApplications({ bankId, regionId, branchId }) {
  const where = [];
  const p = {};
  if (bankId) { where.push('a.bank_id = :bank'); p[':bank'] = bankId; }
  if (regionId) { where.push('a.region_id = :region'); p[':region'] = regionId; }
  if (branchId) { where.push('a.branch_id = :branch'); p[':branch'] = branchId; }
  return query(`${SQL_APP_LIST} ${where.length ? 'WHERE ' + where.join(' AND ') : ''}`, p);
}

export const SQL_BANK_SUMMARY = `
SELECT b.bank_id, b.bank_name, b.short_name, b.bank_type,
       COUNT(DISTINCT br.branch_id)                                         AS branches,
       COUNT(a.application_id)                                              AS total,
       COALESCE(SUM(a.status = 'Approved'), 0)                              AS approved,
       COALESCE(SUM(a.status = 'Pending'), 0)                               AS pending,
       COALESCE(SUM(a.status = 'Rejected'), 0)                              AS rejected,
       COALESCE(SUM(a.status = 'Pending' AND a.deadline < :today), 0)       AS overdue,
       COALESCE(SUM(a.risk_band = 'High' AND a.status = 'Approved'), 0)     AS high_appr,
       COALESCE(SUM(a.risk_band = 'High' AND a.status <> 'Pending'), 0)     AS high_dec,
       COALESCE(SUM(a.risk_band = 'High'), 0)                               AS high_total,
       COALESCE(SUM(a.risk_band = 'Low' AND a.status = 'Approved'), 0)      AS low_appr,
       COALESCE(SUM(a.risk_band = 'Low' AND a.status <> 'Pending'), 0)      AS low_dec,
       COALESCE(SUM(CASE WHEN a.status = 'Approved' THEN a.sanctioned_amount END), 0) AS sanctioned
  FROM bank b
  JOIN branch br            ON br.bank_id = b.bank_id
  LEFT JOIN v_application a ON a.branch_id = br.branch_id
 WHERE br.region_id = :region
 GROUP BY b.bank_id
 ORDER BY total DESC`;

export function bankSummary(regionId) {
  return query(SQL_BANK_SUMMARY, { ':region': regionId, ':today': todayISO() });
}

export const SQL_REGION_SUMMARY = `
SELECT r.region_id, r.region_name, r.division,
       COUNT(a.application_id)                                        AS total,
       COALESCE(SUM(a.status = 'Approved'), 0)                        AS approved,
       COALESCE(SUM(a.status = 'Pending'), 0)                         AS pending,
       COALESCE(SUM(a.status = 'Rejected'), 0)                        AS rejected,
       COALESCE(SUM(a.status = 'Pending' AND a.deadline < :today), 0) AS overdue,
       COALESCE(SUM(a.risk_band = 'High' AND a.status = 'Approved'), 0) AS high_appr,
       COALESCE(SUM(a.risk_band = 'High' AND a.status <> 'Pending'), 0) AS high_dec
  FROM region r
  LEFT JOIN v_application a ON a.region_id = r.region_id
 GROUP BY r.region_id
 ORDER BY r.region_name`;

export function regionSummary() {
  return query(SQL_REGION_SUMMARY, { ':today': todayISO() });
}

export function applicationDetail(appId) {
  const p = { ':id': appId };
  const app = one(`
    SELECT a.*, s.scheme_code, s.scheme_name, s.govt_guarantee_pct, s.sla_days, s.interest_rate, s.max_amount,
           br.branch_name, br.ifsc, b.bank_name, b.short_name, b.bank_type, r.region_name, r.division,
           o.officer_name, o.designation, ra.assessed_on, ra.model_version
      FROM v_application a
      JOIN scheme s  ON s.scheme_id  = a.scheme_id
      JOIN branch br ON br.branch_id = a.branch_id
      JOIN bank b    ON b.bank_id    = br.bank_id
      JOIN region r  ON r.region_id  = br.region_id
      LEFT JOIN officer o ON o.officer_id = a.officer_id
      LEFT JOIN risk_assessment ra ON ra.application_id = a.application_id
     WHERE a.application_id = :id`, p);
  if (!app) return null;
  const fp = { ':f': app.farmer_id };
  return {
    app,
    farmer: one(`SELECT f.*, r.region_name, v.total_land_acres, v.owned_land_acres, v.farmer_category
                   FROM farmer f JOIN region r ON r.region_id = f.region_id
                   JOIN v_farmer_profile v ON v.farmer_id = f.farmer_id
                  WHERE f.farmer_id = :f`, fp),
    land: query('SELECT * FROM land_holding WHERE farmer_id = :f ORDER BY land_id', fp),
    livestock: query(`SELECT t.animal_name, h.head_count, t.unit_value, h.head_count * t.unit_value AS value
                        FROM livestock_holding h JOIN animal_type t ON t.animal_type_id = h.animal_type_id
                       WHERE h.farmer_id = :f ORDER BY value DESC`, fp),
    loans: query('SELECT * FROM existing_loan WHERE farmer_id = :f', fp),
    crops: query(`SELECT c.crop_name, c.season, ac.area_acres FROM application_crop ac
                    JOIN crop c ON c.crop_id = ac.crop_id WHERE ac.application_id = :id`, p),
    notices: query('SELECT * FROM govt_notice WHERE application_id = :id ORDER BY sent_on DESC', p),
    explain: app.decision_path ? JSON.parse(app.decision_path) : null,
  };
}

export function recordDecision({ appId, officerId, decision, reason, sanctioned }) {
  run(`INSERT INTO loan_decision (application_id, officer_id, decision, reason, sanctioned_amount, decided_on)
       VALUES (:a, :o, :d, :r, :s, :t)`,
  { ':a': appId, ':o': officerId, ':d': decision, ':r': reason, ':s': decision === 'Approved' ? sanctioned : null, ':t': todayISO() });
  run('UPDATE govt_notice SET acknowledged = 1 WHERE application_id = :a', { ':a': appId });
  commit();
}

export function sendNotice(appId, message) {
  run('INSERT INTO govt_notice (application_id, message, sent_on, acknowledged) VALUES (:a, :m, :t, 0)',
    { ':a': appId, ':m': message, ':t': todayISO() });
  commit();
}

export function acknowledgeNotice(noticeId) {
  run('UPDATE govt_notice SET acknowledged = 1 WHERE notice_id = :n', { ':n': noticeId });
  commit();
}

// ---------- Credit-limit guardrail ----------
// A farmer may hold several loans, but pending + approved loans together must stay within
// MIN(annual income x multiple, ceiling). The same rule is enforced by the database trigger
// trg_credit_limit (schema.sql), so the form check below is for clear messages, not the only guard.
export function creditSettings() {
  const m = Object.fromEntries(query("SELECT meta_key, meta_value FROM app_meta WHERE meta_key LIKE 'credit_limit_%'")
    .map((r) => [r.meta_key, Number(r.meta_value)]));
  return { multiple: m.credit_limit_income_multiple, ceiling: m.credit_limit_ceiling };
}
export function creditLimitFor(income) {
  const { multiple, ceiling } = creditSettings();
  return Math.floor(Math.min(Number(income || 0) * multiple, ceiling));
}
export function farmerCredit(farmerId) {
  return one('SELECT credit_limit, used, available FROM v_farmer_credit WHERE farmer_id = :f', { ':f': farmerId });
}
const friendly = (e) => (/CREDIT_LIMIT/.test(String(e.message || e))
  ? new Error('This loan would take you over your credit limit. The database refused it; please request a smaller amount.')
  : e);

// Writes one loan application (+ crops) and its Random Forest score. Used inside a transaction.
function insertLoan(farmerId, loan, t) {
  const scheme = one('SELECT * FROM scheme WHERE scheme_id = :s', { ':s': Number(loan.scheme_id) });
  const amount = Number(loan.amount_requested);
  const appId = run(`
    INSERT INTO loan_application (farmer_id, branch_id, scheme_id, amount_requested, purpose, tenure_months, applied_on, deadline)
    VALUES (:f, :b, :s, :amt, :p, :ten, :t, :dl)`, {
    ':f': farmerId, ':b': Number(loan.branch_id), ':s': scheme.scheme_id, ':amt': amount, ':p': loan.purpose,
    ':ten': Number(loan.tenure_months), ':t': t, ':dl': addDays(t, scheme.sla_days),
  });
  loan.crops.forEach((c) => run('INSERT INTO application_crop (application_id, crop_id, area_acres) VALUES (:a, :c, :ar)',
    { ':a': appId, ':c': Number(c.crop_id), ':ar': Number(c.area_acres) }));
  const result = predict(computeFeatures(farmerId, amount));
  run(`INSERT INTO risk_assessment (application_id, model_version, risk_score, risk_band, decision_path, assessed_on)
       VALUES (:a, :m, :s, :b, :p, :t)`,
  { ':a': appId, ':m': getModel().model_version, ':s': result.score, ':b': result.band, ':p': JSON.stringify(result.explain), ':t': t });
  return { appId, farmerId, ...result, deadline: addDays(t, scheme.sla_days) };
}

// New farmer registers and applies: one transaction writes farmer, land, livestock,
// existing loans, the application, its crops and its risk score.
export function submitApplication(form) {
  try {
    return transaction(() => {
      const t = todayISO();
      const farmerId = run(`
        INSERT INTO farmer (full_name, father_name, gender, dob, aadhaar_last4, phone, village, region_id,
                            social_category, annual_income, family_size, photo, registered_on)
        VALUES (:n, :fa, :g, :dob, :aa, :ph, :v, :r, :c, :inc, :fs, :photo, :t)`, {
        ':n': form.full_name, ':fa': form.father_name, ':g': form.gender, ':dob': form.dob,
        ':aa': form.aadhaar.slice(-4), ':ph': form.phone, ':v': form.village, ':r': Number(form.region_id),
        ':c': form.social_category, ':inc': Number(form.annual_income), ':fs': Number(form.family_size),
        ':photo': form.photo || null, ':t': t,
      });
      form.land.forEach((l) => run(`INSERT INTO land_holding (farmer_id, khasra_no, area_acres, ownership, irrigation)
                                      VALUES (:f, :k, :a, :o, :i)`,
      { ':f': farmerId, ':k': l.khasra_no, ':a': Number(l.area_acres), ':o': l.ownership, ':i': l.irrigation }));
      Object.entries(form.livestock).forEach(([aid, c]) => Number(c) > 0 && run(
        'INSERT INTO livestock_holding (farmer_id, animal_type_id, head_count) VALUES (:f, :a, :c)',
        { ':f': farmerId, ':a': Number(aid), ':c': Number(c) }));
      form.loans.forEach((l) => run(`INSERT INTO existing_loan (farmer_id, lender_name, outstanding_amount, overdue_months)
                                       VALUES (:f, :l, :o, :m)`,
      { ':f': farmerId, ':l': l.lender_name, ':o': Number(l.outstanding_amount), ':m': Number(l.overdue_months || 0) }));
      return insertLoan(farmerId, form, t);
    });
  } catch (e) { throw friendly(e); }
}

// A signed-in farmer applies for another loan. Profile (land, livestock, income) is already on file.
export function submitLoan(farmerId, loan) {
  try {
    return transaction(() => insertLoan(farmerId, loan, todayISO()));
  } catch (e) { throw friendly(e); }
}

export function farmerApplications(farmerId) {
  return query(`SELECT a.*, s.scheme_name, s.scheme_code, br.branch_name, b.bank_name
      FROM v_application a JOIN scheme s ON s.scheme_id = a.scheme_id
      JOIN branch br ON br.branch_id = a.branch_id JOIN bank b ON b.bank_id = br.bank_id
     WHERE a.farmer_id = :f ORDER BY a.applied_on DESC, a.application_id DESC`, { ':f': farmerId });
}
