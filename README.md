# KrishiNyay: Fair Farm Credit Monitor (Uttar Pradesh)

A three-persona dashboard for government-backed agricultural loans:

| Persona | What they do |
|---|---|
| **Farmer** | Apply digitally (5-step form, photo upload), track status and the bank's reason |
| **Overview** | Problem, solution and result on one page, live KPIs and a guided demo order (landing page) |
| **Bank officer** | Queue sorted by Random Forest risk score (high-risk first), top reasons behind each score, grant/reject with a mandatory reason, see Govt notices |
| **Government (UP)** | District → banks → Accepted / Pending / Rejected → farmer file; flags banks avoiding high-risk farmers, overdue cases, sends notices |
| **Risk Model** | Decision Tree (v1) vs Random Forest (v2): scorecard, bad-loan curve, ROC, what-if simulator, tree explorer |
| **Database** | 1NF→2NF walkthrough on live data, tables & keys, read-only SQL console |

## Stack
- **React + Vite** (static site, deploys to Vercel as-is)
- **SQLite in the browser** via `sql.js` (WebAssembly). Schema: `public/data/schema.sql` (17 tables, 2 views). Changes persist in IndexedDB.
- **Random Forest** (scikit-learn, 100 trees, depth 10, min 20 farmers per leaf), trained in `ml/generate_and_train_rf.py`, exported in a compact form to `public/data/model.json` (0.6 MB) and scored in the browser (`src/model.js`). Each score is split into per-feature reasons that add up exactly to the score.
- The v1 single decision tree (`ml/generate_and_train.py`) is kept as the baseline.

| On 3,750 unseen farmers | v1 Decision Tree | v2 Random Forest | Best possible* |
|---|---|---|---|
| Accuracy | 86.4% | **87.6%** | 87.8% |
| ROC-AUC | 0.918 | **0.932** | 0.933 |
| Defaulters caught (recall) | 66.7% | **73.4%** | |
| Defaulters among approved, at 70% approval | 10.4% | **8.9%** | |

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
- *Data & Model → Reset demo data* restores the seed.
- *Farmer → Fill sample · sharecropper* creates a high-risk applicant in 10 seconds.
- All farmer, officer and decision records are synthetic.
