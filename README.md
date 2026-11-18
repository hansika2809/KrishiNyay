# KrishiNyay: Fair Farm Credit Monitor (Uttar Pradesh)

A three-persona dashboard for government-backed agricultural loans:

| Persona | What they do |
|---|---|
| **Farmer** | Apply digitally (5-step form, photo upload), track status and the bank's reason |
| **Bank officer** | Queue sorted by decision-tree risk score (high-risk first), grant/reject with a mandatory reason, see Govt notices |
| **Government (UP)** | District → banks → Accepted / Pending / Rejected → farmer file; flags banks avoiding high-risk farmers, overdue cases, sends notices |
| **Data & Model** | 1NF→2NF walkthrough on live data, tables & keys, read-only SQL console, the trained decision tree |

## Stack
- **React + Vite** (static site, deploys to Vercel as-is)
- **SQLite in the browser** via `sql.js` (WebAssembly). Schema: `public/data/schema.sql` (17 tables, 2 views). Changes persist in IndexedDB.
- **Decision tree** (scikit-learn CART, Gini, depth 5), trained in `ml/generate_and_train.py`, exported to `public/data/model.json`, scored in JS (`src/model.js`).

## Run locally
```bash
npm install
npm run dev            # http://localhost:5173
```

## Re-generate data / retrain model
```bash
pip install scikit-learn numpy
npm run train          # writes public/data/model.json, seed.sql, ml/model_report.txt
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
