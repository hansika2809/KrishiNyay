# KrishiNyay: Fair Farm Credit Monitor (Uttar Pradesh)

A three-user platform for government-backed agricultural loans. The first page asks who you are; each user signs in with an ID.

| User | ID | What they do |
|---|---|---|
| **Farmer** | `F-0153` | See all their loan applications and status, or apply for a new loan within their credit limit. New farmers register and get an ID. |
| **Bank officer** | `BO-0012` | Their branch's queue sorted by Random Forest risk score (high-risk first), top reasons behind each score, grant/reject with a mandatory reason, see Govt notices |
| **Government official** | `UP-AGRI-001` (state), `UP-DAO-01`…`12` (district) | District → banks → Accepted / Pending / Rejected → farmer file; flags banks avoiding high-risk farmers, overdue cases, sends notices |
| **Database** (no sign-in) | | 1NF→2NF walkthrough on live data, tables & keys, read-only SQL console |

### Credit-limit guardrail
A farmer may hold several loans, but **pending + approved loans together must stay within one credit limit**:
`MIN(annual income × 3, ₹10,00,000)` (both numbers live in `app_meta`). Rejected applications do not count.
The apply form shows the remaining limit and blocks larger amounts, and the database enforces the same rule with the
`trg_credit_limit` trigger on `loan_application`, so the limit holds even if the form is bypassed (see `v_farmer_credit`).

## Stack
- **React + Vite** (static site, deploys to Vercel as-is)
- **SQLite in the browser** via `sql.js` (WebAssembly). Schema: `public/data/schema.sql` (18 tables, 3 views, 1 trigger). Changes persist in IndexedDB.
- **Random Forest** (scikit-learn, 100 trees, depth 10, min 20 farmers per leaf), trained in `ml/generate_and_train.py`, exported in a compact form to `public/data/model.json` (0.6 MB) and scored in the browser (`src/model.js`). Each score is split into per-feature reasons that add up exactly to the score.

| On 3,750 unseen farmers | Random Forest | Best possible* |
|---|---|---|
| Accuracy | **87.6%** | 87.8% |
| ROC-AUC | **0.932** | 0.933 |
| Defaulters caught (recall) | **73.4%** | |
| Defaulters among approved, at 70% approval | **8.9%** (29.6% without a score) | |

\* scoring with the hidden formula that generated the synthetic data. Full report: `ml/model_report.txt`.

## Run locally
```bash
npm install
npm run dev            # http://localhost:5173
```

## Re-generate data / retrain model
```bash
pip install scikit-learn numpy
npm run train          # Random Forest: writes public/data/model.json, seed.sql, ml/model_report.txt
```
(After changing seed data, bump `IDB_KEY` in `src/db.js` so browsers reload it.)

## Deploy to Vercel
Option A (website): push this folder to GitHub → vercel.com → *Add New Project* → import repo → Framework **Vite** → Deploy.

Option B (CLI):
```bash
npm i -g vercel
vercel login
vercel --prod
```

## Demo tips
- The sign-in page lists demo IDs for each user (e.g. a farmer with 2 loans and limit left, and one whose limit is used up).
- *Database → Reset demo data* restores the seed.
- *New farmer? Register → Fill sample · sharecropper* creates a high-risk applicant in 10 seconds.
- All farmer, officer and decision records are synthetic.
