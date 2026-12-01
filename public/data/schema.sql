-- =====================================================================
-- KrishiNyay : Agricultural Loan Transparency Platform (Uttar Pradesh)
-- Relational schema (SQLite dialect, runs in-browser via sql.js)
--
-- Normalisation notes
--   1NF : every column holds one atomic value. Repeating groups from the
--         paper form (many land plots, many animals, many crops, many
--         existing loans) are moved into their own child tables.
--   2NF : every table with a composite key (livestock_holding,
--         application_crop) stores only facts that depend on the WHOLE key.
--         Facts that depend on part of the key (animal value, crop season)
--         live in lookup tables (animal_type, crop).
--   3NF : no non-key column depends on another non-key column
--         (e.g. bank_name lives in bank, not in branch; division lives in
--         region, not in farmer). Derived values such as farmer category
--         (Marginal/Small/...) and application status are computed in VIEWs
--         instead of being stored twice.
-- =====================================================================

PRAGMA foreign_keys = ON;

-- ---------- Reference / master tables ----------

CREATE TABLE region (
  region_id     INTEGER PRIMARY KEY,
  region_name   TEXT    NOT NULL UNIQUE,      -- district
  division      TEXT    NOT NULL,             -- revenue division
  agro_zone     TEXT    NOT NULL
);

CREATE TABLE bank (
  bank_id       INTEGER PRIMARY KEY,
  bank_name     TEXT    NOT NULL UNIQUE,
  short_name    TEXT    NOT NULL UNIQUE,
  bank_type     TEXT    NOT NULL
                CHECK (bank_type IN ('Public Sector','Regional Rural','Cooperative','Private'))
);

CREATE TABLE branch (
  branch_id     INTEGER PRIMARY KEY,
  bank_id       INTEGER NOT NULL REFERENCES bank(bank_id),
  region_id     INTEGER NOT NULL REFERENCES region(region_id),
  branch_name   TEXT    NOT NULL,
  ifsc          TEXT    NOT NULL UNIQUE,
  UNIQUE (bank_id, region_id, branch_name)
);

CREATE TABLE officer (
  officer_id    INTEGER PRIMARY KEY,
  branch_id     INTEGER NOT NULL REFERENCES branch(branch_id),
  officer_name  TEXT    NOT NULL,
  designation   TEXT    NOT NULL
);

-- State / district agriculture officials who sign in to the monitoring dashboard.
-- region_id NULL = state-wide access; otherwise the official sees one district.
CREATE TABLE govt_official (
  official_id   TEXT    PRIMARY KEY,               -- login ID, e.g. UP-AGRI-001, UP-DAO-01
  official_name TEXT    NOT NULL,
  designation   TEXT    NOT NULL,
  region_id     INTEGER REFERENCES region(region_id)
);

CREATE TABLE scheme (
  scheme_id          INTEGER PRIMARY KEY,
  scheme_code        TEXT    NOT NULL UNIQUE,
  scheme_name        TEXT    NOT NULL,
  max_amount         INTEGER NOT NULL,
  interest_rate      REAL    NOT NULL,       -- % p.a. (demo values)
  govt_guarantee_pct INTEGER NOT NULL,       -- share of loan backed by govt fund
  sla_days           INTEGER NOT NULL        -- days the bank has to decide
);

CREATE TABLE animal_type (
  animal_type_id INTEGER PRIMARY KEY,
  animal_name    TEXT    NOT NULL UNIQUE,
  unit_value     INTEGER NOT NULL            -- standard valuation per head (Rs)
);

CREATE TABLE crop (
  crop_id       INTEGER PRIMARY KEY,
  crop_name     TEXT    NOT NULL UNIQUE,
  season        TEXT    NOT NULL CHECK (season IN ('Kharif','Rabi','Zaid','Perennial'))
);

-- ---------- Farmer and their assets ----------

CREATE TABLE farmer (
  farmer_id       INTEGER PRIMARY KEY,
  full_name       TEXT    NOT NULL,
  father_name     TEXT    NOT NULL,
  gender          TEXT    NOT NULL CHECK (gender IN ('Male','Female','Other')),
  dob             TEXT    NOT NULL,          -- ISO date
  aadhaar_last4   TEXT    NOT NULL,          -- only last 4 digits stored (privacy)
  phone           TEXT    NOT NULL UNIQUE,
  village         TEXT    NOT NULL,
  region_id       INTEGER NOT NULL REFERENCES region(region_id),
  social_category TEXT    NOT NULL CHECK (social_category IN ('General','OBC','SC','ST')),
  annual_income   INTEGER NOT NULL CHECK (annual_income >= 0),
  family_size     INTEGER NOT NULL CHECK (family_size > 0),
  photo           TEXT,                      -- data-URL (NULL = generated avatar)
  registered_on   TEXT    NOT NULL
);

CREATE TABLE land_holding (
  land_id       INTEGER PRIMARY KEY,
  farmer_id     INTEGER NOT NULL REFERENCES farmer(farmer_id) ON DELETE CASCADE,
  khasra_no     TEXT    NOT NULL,            -- plot number in revenue record
  area_acres    REAL    NOT NULL CHECK (area_acres > 0),
  ownership     TEXT    NOT NULL CHECK (ownership IN ('Owned','Leased','Sharecropped')),
  irrigation    TEXT    NOT NULL CHECK (irrigation IN ('Canal','Tubewell','Rainfed')),
  UNIQUE (farmer_id, khasra_no)
);

-- composite key (farmer_id, animal_type_id); unit_value is NOT here (2NF)
CREATE TABLE livestock_holding (
  farmer_id       INTEGER NOT NULL REFERENCES farmer(farmer_id) ON DELETE CASCADE,
  animal_type_id  INTEGER NOT NULL REFERENCES animal_type(animal_type_id),
  head_count      INTEGER NOT NULL CHECK (head_count > 0),
  PRIMARY KEY (farmer_id, animal_type_id)
);

CREATE TABLE existing_loan (
  existing_loan_id   INTEGER PRIMARY KEY,
  farmer_id          INTEGER NOT NULL REFERENCES farmer(farmer_id) ON DELETE CASCADE,
  lender_name        TEXT    NOT NULL,
  outstanding_amount INTEGER NOT NULL CHECK (outstanding_amount >= 0),
  overdue_months     INTEGER NOT NULL DEFAULT 0 CHECK (overdue_months >= 0)
);

-- ---------- Loan workflow ----------

CREATE TABLE loan_application (
  application_id   INTEGER PRIMARY KEY,
  farmer_id        INTEGER NOT NULL REFERENCES farmer(farmer_id),
  branch_id        INTEGER NOT NULL REFERENCES branch(branch_id),
  scheme_id        INTEGER NOT NULL REFERENCES scheme(scheme_id),
  amount_requested INTEGER NOT NULL CHECK (amount_requested > 0),
  purpose          TEXT    NOT NULL,
  tenure_months    INTEGER NOT NULL,
  applied_on       TEXT    NOT NULL,
  deadline         TEXT    NOT NULL          -- applied_on + scheme.sla_days (fixed at apply time)
);

-- composite key (application_id, crop_id); season is NOT here (2NF)
CREATE TABLE application_crop (
  application_id  INTEGER NOT NULL REFERENCES loan_application(application_id) ON DELETE CASCADE,
  crop_id         INTEGER NOT NULL REFERENCES crop(crop_id),
  area_acres      REAL    NOT NULL CHECK (area_acres > 0),
  PRIMARY KEY (application_id, crop_id)
);

-- 1 : 1 with loan_application, written by the decision-tree model
CREATE TABLE risk_assessment (
  application_id  INTEGER PRIMARY KEY REFERENCES loan_application(application_id) ON DELETE CASCADE,
  model_version   TEXT    NOT NULL,
  risk_score      INTEGER NOT NULL CHECK (risk_score BETWEEN 0 AND 100),
  risk_band       TEXT    NOT NULL CHECK (risk_band IN ('Low','Medium','High')),
  decision_path   TEXT    NOT NULL,          -- JSON list of rules the tree followed
  assessed_on     TEXT    NOT NULL
);

-- 1 : 0..1 with loan_application; no row = still pending
CREATE TABLE loan_decision (
  application_id    INTEGER PRIMARY KEY REFERENCES loan_application(application_id) ON DELETE CASCADE,
  officer_id        INTEGER NOT NULL REFERENCES officer(officer_id),
  decision          TEXT    NOT NULL CHECK (decision IN ('Approved','Rejected')),
  reason            TEXT    NOT NULL CHECK (length(reason) >= 10),
  sanctioned_amount INTEGER,
  decided_on        TEXT    NOT NULL,
  CHECK ((decision = 'Approved' AND sanctioned_amount > 0) OR
         (decision = 'Rejected' AND sanctioned_amount IS NULL))
);

CREATE TABLE govt_notice (
  notice_id       INTEGER PRIMARY KEY,
  application_id  INTEGER NOT NULL REFERENCES loan_application(application_id),
  message         TEXT    NOT NULL,
  sent_on         TEXT    NOT NULL,
  acknowledged    INTEGER NOT NULL DEFAULT 0 CHECK (acknowledged IN (0,1))
);

CREATE TABLE app_meta (
  meta_key   TEXT PRIMARY KEY,
  meta_value TEXT NOT NULL
);

-- ---------- Indexes for dashboard queries ----------
CREATE INDEX idx_branch_region     ON branch(region_id);
CREATE INDEX idx_branch_bank       ON branch(bank_id);
CREATE INDEX idx_app_branch        ON loan_application(branch_id);
CREATE INDEX idx_app_farmer        ON loan_application(farmer_id);
CREATE INDEX idx_land_farmer       ON land_holding(farmer_id);
CREATE INDEX idx_exloan_farmer     ON existing_loan(farmer_id);
CREATE INDEX idx_notice_app        ON govt_notice(application_id);

-- ---------- Views (derived data is computed, never stored twice) ----------

-- Farmer category from total land (Agriculture Census definition)
CREATE VIEW v_farmer_profile AS
SELECT f.farmer_id,
       COALESCE(SUM(l.area_acres), 0)                                         AS total_land_acres,
       COALESCE(SUM(CASE WHEN l.ownership = 'Owned' THEN l.area_acres END), 0) AS owned_land_acres,
       CASE
         WHEN COALESCE(SUM(l.area_acres), 0) < 2.47  THEN 'Marginal'
         WHEN COALESCE(SUM(l.area_acres), 0) < 4.94  THEN 'Small'
         WHEN COALESCE(SUM(l.area_acres), 0) < 9.88  THEN 'Semi-Medium'
         ELSE 'Medium/Large'
       END AS farmer_category
FROM farmer f
LEFT JOIN land_holding l ON l.farmer_id = f.farmer_id
GROUP BY f.farmer_id;

-- Application status is derived from loan_decision
CREATE VIEW v_application AS
SELECT a.*,
       COALESCE(d.decision, 'Pending')                         AS status,
       d.reason, d.sanctioned_amount, d.decided_on, d.officer_id,
       r.risk_score, r.risk_band, r.decision_path,
       br.bank_id, br.region_id
FROM loan_application a
JOIN branch br            ON br.branch_id = a.branch_id
LEFT JOIN loan_decision d ON d.application_id = a.application_id
LEFT JOIN risk_assessment r ON r.application_id = a.application_id;


-- ---------- Credit-limit guardrail ----------
-- A farmer may hold several loans, but pending + approved loans together must stay
-- within one limit tied to repayment capacity:
--   credit_limit = MIN(annual_income x credit_limit_income_multiple, credit_limit_ceiling)
-- Both settings live in app_meta. Rejected applications do not count; an approved
-- loan counts at its sanctioned amount, a pending one at the amount requested.
CREATE VIEW v_farmer_credit AS
SELECT x.farmer_id, x.credit_limit, x.used, x.credit_limit - x.used AS available
FROM (
  SELECT f.farmer_id,
         CAST(MIN(f.annual_income * (SELECT CAST(meta_value AS REAL) FROM app_meta WHERE meta_key = 'credit_limit_income_multiple'),
                  (SELECT CAST(meta_value AS INTEGER) FROM app_meta WHERE meta_key = 'credit_limit_ceiling')) AS INTEGER) AS credit_limit,
         COALESCE(SUM(CASE WHEN d.decision = 'Approved' THEN d.sanctioned_amount
                           WHEN d.application_id IS NULL THEN a.amount_requested
                           ELSE 0 END), 0) AS used
  FROM farmer f
  LEFT JOIN loan_application a ON a.farmer_id = f.farmer_id
  LEFT JOIN loan_decision d    ON d.application_id = a.application_id
  GROUP BY f.farmer_id
) x;

-- The database itself refuses an application that would take a farmer over the limit,
-- even if the web form were bypassed.
CREATE TRIGGER trg_credit_limit
BEFORE INSERT ON loan_application
WHEN NEW.amount_requested > (SELECT available FROM v_farmer_credit WHERE farmer_id = NEW.farmer_id)
BEGIN
  SELECT RAISE(ABORT, 'CREDIT_LIMIT: pending and approved loans would exceed this farmer''s credit limit');
END;
