"""
KrishiNyay - synthetic data generation + Random Forest risk model.

Outputs
  public/data/model.json   random forest exported as JSON (used by the web app)
  public/data/seed.sql     INSERT statements for every table (demo data, Uttar Pradesh)
  ml/model_report.txt      accuracy, confusion matrix, feature importance

All farmers, officers and decisions are SYNTHETIC. Bank behaviour is simulated
to demonstrate the monitoring dashboard and does not describe any real bank.

Run:  python ml/generate_and_train.py   (or: npm run train)
"""
import json
import math
import random
import datetime as dt
from pathlib import Path

import numpy as np
from sklearn.ensemble import RandomForestClassifier
from sklearn.model_selection import train_test_split, cross_val_score
from sklearn.metrics import (accuracy_score, roc_auc_score, confusion_matrix, recall_score,
                             precision_score, brier_score_loss)

ROOT = Path(__file__).resolve().parent.parent
OUT_DATA = ROOT / "public" / "data"
SEED_DATE = dt.date(2026, 11, 19)          # app shifts all dates so "today" == this date
LAND_VALUE_PER_ACRE = 600_000               # notional collateral value of owned land (Rs)
MODEL_VERSION = "rf-1"
CREDIT_LIMIT_MULTIPLE = 3          # credit limit = annual income x 3 ...
CREDIT_LIMIT_CEILING = 1_000_000   # ... but never above Rs 10 lakh (pending + approved loans together)

random.seed(7)
rng = np.random.default_rng(7)

# ---------------------------------------------------------------- reference data
REGIONS = [  # id, district, division, agro-climatic zone
    (1, "Lucknow", "Lucknow", "Central Plain"),
    (2, "Barabanki", "Ayodhya", "Central Plain"),
    (3, "Sitapur", "Lucknow", "Central Plain"),
    (4, "Kanpur Nagar", "Kanpur", "Central Plain"),
    (5, "Varanasi", "Varanasi", "Eastern Plain"),
    (6, "Gorakhpur", "Gorakhpur", "North-Eastern Plain"),
    (7, "Prayagraj", "Prayagraj", "Vindhyan"),
    (8, "Agra", "Agra", "South-Western Semi-arid"),
    (9, "Meerut", "Meerut", "Western Plain"),
    (10, "Bareilly", "Bareilly", "Mid-Western Plain"),
    (11, "Jhansi", "Jhansi", "Bundelkhand"),
    (12, "Ayodhya", "Ayodhya", "Eastern Plain"),
]
RAINFED_SHARE = {"Bundelkhand": 0.6, "Vindhyan": 0.45, "South-Western Semi-arid": 0.4}

BANKS = [  # id, name, short, type
    (1, "State Bank of India", "SBI", "Public Sector"),
    (2, "Punjab National Bank", "PNB", "Public Sector"),
    (3, "Bank of Baroda", "BoB", "Public Sector"),
    (4, "Canara Bank", "Canara", "Public Sector"),
    (5, "Uttar Pradesh Gramin Bank", "UPGB", "Regional Rural"),
    (6, "UP Cooperative Bank", "UPCB", "Cooperative"),
    (7, "HDFC Bank", "HDFC", "Private"),
    (8, "ICICI Bank", "ICICI", "Private"),
]

# Simulated behaviour: P(approve | decided, band), P(left pending | band), lateness
BANK_BEHAVIOUR = {
    1: dict(approve={"Low": .90, "Medium": .80, "High": .62}, pend_high=.12, pend=.10, late=.10),
    2: dict(approve={"Low": .92, "Medium": .70, "High": .35}, pend_high=.30, pend=.12, late=.30),
    3: dict(approve={"Low": .90, "Medium": .75, "High": .48}, pend_high=.20, pend=.12, late=.20),
    4: dict(approve={"Low": .88, "Medium": .78, "High": .58}, pend_high=.14, pend=.10, late=.12),
    5: dict(approve={"Low": .88, "Medium": .82, "High": .70}, pend_high=.10, pend=.10, late=.15),
    6: dict(approve={"Low": .85, "Medium": .72, "High": .50}, pend_high=.28, pend=.25, late=.45),
    7: dict(approve={"Low": .95, "Medium": .55, "High": .12}, pend_high=.45, pend=.10, late=.35),
    8: dict(approve={"Low": .94, "Medium": .58, "High": .15}, pend_high=.42, pend=.10, late=.30),
}
REGION_BANKS = {  # which banks have a branch in each district
    1: [1, 2, 3, 5, 7, 8], 2: [1, 2, 5, 6, 7], 3: [1, 3, 5, 6, 8], 4: [1, 2, 4, 5, 7, 8],
    5: [1, 3, 4, 5, 7], 6: [1, 2, 5, 6, 8], 7: [1, 3, 4, 5, 6, 7], 8: [1, 2, 4, 5, 8],
    9: [1, 2, 3, 5, 7, 8], 10: [1, 3, 5, 6, 7], 11: [1, 2, 4, 5, 6], 12: [1, 3, 5, 6, 8],
}
BRANCH_SUFFIX = ["Main", "Krishi Mandi", "Tehsil Road", "Kasba", "Chowk", "Station Road"]

SCHEMES = [  # id, code, name, max, rate, guarantee%, sla
    (1, "KCC", "Kisan Credit Card (Crop Loan)", 300_000, 7.0, 75, 14),
    (2, "DEDS", "Dairy Entrepreneurship Development", 700_000, 9.0, 50, 21),
    (3, "KUSUM", "PM-KUSUM Solar Pump Loan", 350_000, 8.5, 60, 30),
    (4, "SMAM", "Farm Mechanisation Loan", 800_000, 9.5, 40, 30),
    (5, "AIF", "Agriculture Infrastructure Fund", 2_000_000, 9.0, 85, 30),
]
ANIMALS = [(1, "Cow", 45_000), (2, "Buffalo", 65_000), (3, "Goat", 8_000),
           (4, "Bullock", 35_000), (5, "Sheep", 7_000)]
ANIMAL_VALUE = {a[0]: a[2] for a in ANIMALS}
CROPS = [(1, "Wheat", "Rabi"), (2, "Paddy", "Kharif"), (3, "Sugarcane", "Perennial"),
         (4, "Mustard", "Rabi"), (5, "Potato", "Rabi"), (6, "Maize", "Kharif"),
         (7, "Arhar (Pigeon pea)", "Kharif"), (8, "Gram", "Rabi"), (9, "Moong", "Zaid"),
         (10, "Vegetables", "Zaid"), (11, "Bajra", "Kharif")]

MALE = ["Ramesh", "Suresh", "Rajesh", "Mahesh", "Ram Prasad", "Shiv Kumar", "Rakesh", "Dinesh",
        "Mukesh", "Santosh", "Radhey Shyam", "Ram Naresh", "Vijay", "Ashok", "Raju", "Sunil",
        "Anil", "Lalji", "Brijesh", "Kamlesh", "Rajendra", "Jagdish", "Harish", "Om Prakash",
        "Satish", "Pawan", "Sanjay", "Manoj", "Devendra", "Ram Kishore", "Phool Chand",
        "Bhola", "Munna Lal", "Ram Avtar", "Shyam Lal", "Kallu"]
FEMALE = ["Sunita", "Geeta", "Kamla", "Savitri", "Shanti", "Urmila", "Rekha", "Asha",
          "Pushpa", "Meena", "Sarita", "Kusum", "Lakshmi", "Phoolmati", "Rani", "Sushila",
          "Anita", "Radha", "Champa", "Bindu"]
M_MALE = ["Iqbal", "Salim", "Rafiq", "Anwar", "Mohd. Yusuf", "Shakeel", "Naseem", "Jameel", "Abdul Karim", "Irfan"]
M_FEMALE = ["Shabnam", "Rukhsana", "Nazma", "Shahnaz", "Sabina", "Farzana"]
M_SURNAMES = ["Ansari", "Qureshi", "Khan", "Siddiqui", "Mansoori", "Saifi"]
SURNAMES = ["Yadav", "Verma", "Maurya", "Kushwaha", "Singh", "Pal", "Prajapati", "Nishad",
            "Chauhan", "Patel", "Gupta", "Sharma", "Tiwari", "Pandey", "Mishra", "Jatav",
            "Saroj", "Lodhi", "Shukla", "Rajput", "Gautam", "Sonkar", "Kashyap", "Baghel",
            "Rawat", "Saini", "Tyagi"]
VILLAGES = ["Rampur", "Shivpur", "Madhopur", "Bhagwanpur", "Kishanpur", "Jamalpur", "Narayanpur",
            "Gopalpur", "Hasanpur", "Chandpur", "Bairiya", "Pipri", "Sarai Kalan", "Dhaurahra",
            "Bisalpur", "Mohammadpur", "Lalganj", "Bakshi Ka Talab", "Malihabad", "Atrauli",
            "Sikandarpur", "Fatehpur", "Bhitauli", "Kakori", "Mahona", "Itaunja", "Nagram",
            "Sarojini Nagar", "Banthra", "Tikait Nagar", "Haidergarh", "Rudauli", "Sohawal"]
OFFICER_FIRST = ["Amit", "Priya", "Rohit", "Neha", "Vikas", "Pooja", "Saurabh", "Ankita",
                 "Gaurav", "Shalini", "Abhishek", "Swati", "Nitin", "Ritu", "Alok", "Kavita"]
LENDERS = ["Primary Agri Cooperative Society", "Village moneylender", "Microfinance (JLG)",
           "SBI (earlier KCC)", "Relative / SHG", "Tractor dealer finance"]


# ---------------------------------------------------------------- profile generator
def make_profile(agro_zone="Central Plain"):
    seg = rng.choice(["Marginal", "Small", "Semi-Medium", "Large"], p=[.56, .24, .14, .06])
    total = {"Marginal": rng.uniform(.3, 2.4), "Small": rng.uniform(2.5, 4.9),
             "Semi-Medium": rng.uniform(5, 9.8), "Large": rng.uniform(10, 22)}[seg]
    landless_tenant = seg == "Marginal" and rng.random() < .14
    n_plots = 1 if total < 1 else int(rng.integers(1, 4))
    cuts = np.sort(rng.uniform(0, total, n_plots - 1))
    areas = np.diff(np.concatenate([[0], cuts, [total]]))
    rainfed_p = RAINFED_SHARE.get(agro_zone, .22)
    plots = []
    for a in areas:
        if a < .05:
            continue
        if landless_tenant:
            own = rng.choice(["Leased", "Sharecropped"])
        else:
            p_own = {"Marginal": .62, "Small": .78, "Semi-Medium": .88, "Large": .94}[seg]
            own = "Owned" if rng.random() < p_own else rng.choice(["Leased", "Sharecropped"])
        irr = "Rainfed" if rng.random() < rainfed_p else rng.choice(["Tubewell", "Canal"], p=[.65, .35])
        plots.append(dict(area=round(float(a), 2), ownership=own, irrigation=irr))
    if not plots:
        plots.append(dict(area=round(float(total), 2), ownership="Leased", irrigation="Rainfed"))

    livestock = {}
    herd_scale = {"Marginal": .8, "Small": 1.4, "Semi-Medium": 2.0, "Large": 2.6}[seg]
    for aid, lam in [(1, .7), (2, .6), (3, .9), (4, .25), (5, .2)]:
        c = int(rng.poisson(lam * herd_scale))
        if c > 0:
            livestock[aid] = c

    tot = sum(p["area"] for p in plots)
    irrig = sum(p["area"] for p in plots if p["irrigation"] != "Rainfed")
    milk = livestock.get(1, 0) * 14_000 + livestock.get(2, 0) * 20_000
    income = 25_000 + tot * (22_000 + 26_000 * (irrig / tot)) + milk + rng.normal(0, 12_000)
    income *= rng.lognormal(0, .25)
    income = int(max(18_000, round(income, -3)))

    existing = []
    if rng.random() < .38:
        for _ in range(int(rng.integers(1, 3))):
            out = int(round(rng.uniform(.1, 1.1) * income, -3))
            od = 0 if rng.random() < .62 else int(rng.integers(1, 10))
            existing.append(dict(lender=random.choice(LENDERS), outstanding=out, overdue=od))

    if seg in ("Semi-Medium", "Large") and rng.random() < .35:
        sid = int(rng.choice([4, 5, 3], p=[.55, .2, .25]))
    elif sum(livestock.get(k, 0) for k in (1, 2)) >= 2 and rng.random() < .35:
        sid = 2
    elif rng.random() < .12:
        sid = 3
    else:
        sid = 1
    base = {1: 40_000 + tot * 55_000, 2: rng.uniform(1.2e5, 4.5e5), 3: rng.uniform(1.5e5, 3.4e5),
            4: rng.uniform(3e5, 7.5e5), 5: rng.uniform(6e5, 1.8e6)}[sid]
    amount = int(min(SCHEMES[sid - 1][3], round(base * rng.uniform(.8, 1.3), -3)))
    return dict(segment=seg, plots=plots, livestock=livestock, income=income,
                family=int(rng.integers(2, 10)), existing=existing, scheme=sid, amount=amount)


FEATURES = [
    ("total_land_acres", "Total land", "acres"),
    ("owned_land_acres", "Owned land", "acres"),
    ("irrigated_share", "Irrigated share of land", "pct"),
    ("livestock_value", "Livestock value", "inr"),
    ("annual_income", "Annual income", "inr"),
    ("existing_outstanding", "Existing loan outstanding", "inr"),
    ("max_overdue_months", "Longest overdue on existing loans", "months"),
    ("loan_to_income", "Loan amount / income", "x"),
    ("debt_to_income", "Existing debt / income", "x"),
    ("collateral_cover", "Collateral cover (assets / loan)", "x"),
    ("family_size", "Family size", "people"),
]


def features(p):
    tot = sum(x["area"] for x in p["plots"])
    owned = sum(x["area"] for x in p["plots"] if x["ownership"] == "Owned")
    irr = sum(x["area"] for x in p["plots"] if x["irrigation"] != "Rainfed")
    lv = sum(ANIMAL_VALUE[a] * c for a, c in p["livestock"].items())
    out = sum(e["outstanding"] for e in p["existing"])
    od = max([e["overdue"] for e in p["existing"]], default=0)
    inc = max(p["income"], 1)
    return dict(
        total_land_acres=tot, owned_land_acres=owned, irrigated_share=irr / tot if tot else 0,
        livestock_value=lv, annual_income=p["income"], existing_outstanding=out,
        max_overdue_months=od, loan_to_income=p["amount"] / inc, debt_to_income=out / inc,
        collateral_cover=(owned * LAND_VALUE_PER_ACRE + lv) / p["amount"], family_size=p["family"],
    )


def true_default_prob(f):
    """Hidden 'ground truth' used only to label synthetic training data."""
    z = (-0.4
         - 1.1 * min(f["collateral_cover"], 4)
         + 1.5 * min(f["loan_to_income"], 4)
         + 0.42 * min(f["max_overdue_months"], 8)
         + 0.7 * min(f["debt_to_income"], 3)
         - 1.0 * f["irrigated_share"]
         - 0.55 * math.log(f["annual_income"] / 100_000)
         + 0.10 * (f["family_size"] - 5))
    return 1 / (1 + math.exp(-z))


# ---------------------------------------------------------------- train model
RF_PARAMS = dict(n_estimators=100, criterion="gini", max_depth=10, min_samples_leaf=20,
                 max_features=0.5, bootstrap=True, oob_score=True, random_state=7, n_jobs=-1)
APPROVAL_RATE = 0.70   # product metric: bank approves its 70% lowest-risk applicants


def export_tree(est):
    """Compact columnar export of one sklearn tree: f=feature (-1 = leaf), t=threshold,
    l/r=children, p=share of defaulters at the node. p is kept for every node (not only
    leaves) so the app can explain a score by how much each question moved it."""
    t = est.tree_
    leaf = t.children_left == -1
    v = t.value[:, 0, :]
    return dict(
        f=[-1 if leaf[i] else int(t.feature[i]) for i in range(t.node_count)],
        t=[0 if leaf[i] else round(float(t.threshold[i]), 4) for i in range(t.node_count)],
        l=[int(x) for x in t.children_left], r=[int(x) for x in t.children_right],
        p=[round(float(v[i, 1] / v[i].sum()), 4) for i in range(t.node_count)],
    )


def evaluate(y_true, prob):
    pred = (prob >= 0.5).astype(int)
    cm = confusion_matrix(y_true, pred)
    approved = prob <= np.quantile(prob, APPROVAL_RATE)
    curve = []   # approval rate -> share of defaulters among the approved
    for a in np.arange(0.30, 0.951, 0.05):
        c = np.quantile(prob, a)
        curve.append([round(float(a), 2), round(float(y_true[prob <= c].mean()), 4)])
    return dict(
        accuracy=round(float(accuracy_score(y_true, pred)), 4),
        roc_auc=round(float(roc_auc_score(y_true, prob)), 4),
        recall=round(float(recall_score(y_true, pred)), 4),        # defaulters caught
        precision=round(float(precision_score(y_true, pred)), 4),  # flagged who really default
        brier=round(float(brier_score_loss(y_true, prob)), 4),
        bad_rate_at_approval=round(float(y_true[approved].mean()), 4),
        confusion=cm.tolist(),
        approval_curve=curve,
    )


def train():
    zones = [r[3] for r in REGIONS]
    N_SAMPLES = 15000
    rows, y, truth = [], [], []
    for _ in range(N_SAMPLES):
        f = features(make_profile(random.choice(zones)))
        rows.append([f[k] for k, _, _ in FEATURES])
        pt = true_default_prob(f)
        truth.append(pt)
        y.append(int(rng.random() < pt))
    X, y, truth = np.array(rows), np.array(y), np.array(truth)
    Xtr, Xte, ytr, yte, _, tte = train_test_split(X, y, truth, test_size=.25, random_state=7, stratify=y)

    rf = RandomForestClassifier(**RF_PARAMS).fit(Xtr, ytr)
    m = evaluate(yte, rf.predict_proba(Xte)[:, 1])
    m["oob_score"] = round(float(rf.oob_score_), 4)
    m["cv_roc_auc"] = round(float(cross_val_score(RandomForestClassifier(**{**RF_PARAMS, "oob_score": False}),
                                                  X, y, cv=5, scoring="roc_auc").mean()), 4)
    # "Oracle" = the hidden formula that generated the synthetic labels: the best any model could do.
    m["ceiling_accuracy"] = round(float(accuracy_score(yte, tte >= .5)), 4)
    m["ceiling_roc_auc"] = round(float(roc_auc_score(yte, tte)), 4)
    m.update(train_rows=int(len(ytr)), test_rows=int(len(yte)), default_rate=round(float(y.mean()), 4))

    names = [k for k, _, _ in FEATURES]
    model = dict(
        model_version=MODEL_VERSION,
        algorithm=f"Random Forest ({RF_PARAMS['n_estimators']} trees, Gini), scikit-learn",
        n_estimators=RF_PARAMS["n_estimators"], max_depth=RF_PARAMS["max_depth"],
        min_samples_leaf=RF_PARAMS["min_samples_leaf"], max_features=RF_PARAMS["max_features"],
        land_value_per_acre=LAND_VALUE_PER_ACRE,
        bands={"High": 55, "Medium": 30},
        approval_rate=APPROVAL_RATE,
        features=[dict(key=k, label=l, unit=u) for k, l, u in FEATURES],
        feature_importance={n: round(float(w), 4) for n, w in zip(names, rf.feature_importances_)},
        metrics=m,
        trees=[export_tree(e) for e in rf.estimators_],
    )

    params = {k: v for k, v in RF_PARAMS.items() if k != "n_jobs"}
    report = [
        "KrishiNyay risk model report: Random Forest", "=" * 44,
        f"Parameters: {params}",
        f"Training rows {len(ytr)}  Test rows {len(yte)}  Default rate {y.mean():.3f}", "",
        f"Accuracy {m['accuracy']:.4f}  ROC-AUC {m['roc_auc']:.4f}  Recall (defaulters caught) {m['recall']:.4f}  "
        f"Precision {m['precision']:.4f}  Brier {m['brier']:.4f}",
        f"Defaulters among approved at {APPROVAL_RATE:.0%} approval: {m['bad_rate_at_approval']:.2%} "
        f"(vs {y.mean():.2%} if approved without a score)",
        f"Confusion (rows actual 0/1, cols predicted 0/1): {m['confusion']}",
        f"Out-of-bag accuracy {m['oob_score']:.4f}   5-fold CV ROC-AUC {m['cv_roc_auc']:.4f}",
        f"Best possible on this synthetic data (hidden formula): accuracy {m['ceiling_accuracy']:.4f}  ROC-AUC {m['ceiling_roc_auc']:.4f}", "",
        "Feature importance:",
        *[f"  {n:24s} {w:.3f}" for n, w in sorted(model["feature_importance"].items(), key=lambda x: -x[1])],
    ]
    (ROOT / "ml" / "model_report.txt").write_text("\n".join(report), encoding="utf-8")
    (OUT_DATA / "model.json").write_text(json.dumps(model, separators=(",", ":")), encoding="utf-8")
    print("\n".join(report))
    return model


def score(model, f):
    """Average the leaf default-share over all trees (same as predict_proba) and split the
    score into per-feature contributions: each time a tree asks about a feature, the change
    in default-share from parent to child is credited to that feature.
    base + sum(contributions) == score, so the reasons always add up."""
    feats = model["features"]
    trees = model["trees"]
    n = len(trees)
    contrib = [0.0] * len(feats)
    total = base = 0.0
    for t in trees:
        i = 0
        base += t["p"][0]
        while t["f"][i] != -1:
            k = t["f"][i]
            j = t["l"][i] if f[feats[k]["key"]] <= t["t"][i] else t["r"][i]
            contrib[k] += t["p"][j] - t["p"][i]
            i = j
        total += t["p"][i]
    s = int(round(total / n * 100))
    band = "High" if s >= model["bands"]["High"] else "Medium" if s >= model["bands"]["Medium"] else "Low"
    drivers = sorted(
        (dict(feature=fd["key"], label=fd["label"], value=round(float(f[fd["key"]]), 4),
              contrib=round(c / n * 100, 1)) for fd, c in zip(feats, contrib)),
        key=lambda d: -abs(d["contrib"]))
    return s, band, dict(kind="rf", base=round(base / n * 100, 1), drivers=drivers[:6])


# ---------------------------------------------------------------- seed data
def q(v):
    if v is None:
        return "NULL"
    if isinstance(v, (int, np.integer)):
        return str(int(v))
    if isinstance(v, (float, np.floating)):
        return repr(round(float(v), 4))
    return "'" + str(v).replace("'", "''") + "'"


def ins(table, cols, rows):
    out = []
    for i in range(0, len(rows), 200):
        chunk = rows[i:i + 200]
        vals = ",\n".join("(" + ",".join(q(v) for v in r) + ")" for r in chunk)
        out.append(f"INSERT INTO {table} ({','.join(cols)}) VALUES\n{vals};")
    return "\n".join(out)


def approve_reason(p, f, band, scheme, sanctioned):
    s = SCHEMES[scheme - 1]
    if band == "High":
        return random.choice([
            f"Approved under {s[1]} with {s[5]}% government credit guarantee; marginal farmer covered under priority-sector target. Repayment linked to crop cycle.",
            f"Low collateral but loan is backed by the {s[2]} guarantee fund. Sanctioned Rs {sanctioned:,} with monitoring of end-use.",
            f"Applicant has limited assets; sanctioned as per government directive for small/marginal farmers under {s[1]}. Crop insurance (PMFBY) linked.",
        ])
    if band == "Medium":
        return random.choice([
            f"Repayment capacity adequate after considering crop and dairy income (Rs {p['income']:,}/yr). Existing dues regular.",
            f"Land records verified ({f['total_land_acres']:.2f} acres). Sanctioned Rs {sanctioned:,} as per scale of finance.",
            "Moderate risk; sanctioned with quarterly review and mandatory crop insurance.",
        ])
    return random.choice([
        f"Adequate collateral (owned land {f['owned_land_acres']:.2f} acres) and stable income. Sanctioned as per scale of finance.",
        f"Strong repayment capacity; collateral cover {f['collateral_cover']:.1f}x. Sanctioned Rs {sanctioned:,}.",
        "Good credit history and clear land title. Sanctioned in full.",
    ])


def reject_reason(p, f, band, biased):
    od = f["max_overdue_months"]
    if od >= 4:
        lender = max(p["existing"], key=lambda e: e["overdue"])["lender"]
        return f"Existing loan with {lender} overdue for {od} months. Applicant advised to regularise dues and re-apply."
    if biased and band != "Low":
        return random.choice([
            "Insufficient collateral security.",
            "Applicant does not have adequate assets to secure the loan.",
            "Branch exposure limit reached for this category.",
            "Applicant does not maintain an existing account with the branch.",
        ])
    return random.choice([
        "Land record (khatauni) does not match the khasra numbers declared in the application.",
        "Requested amount exceeds scale of finance for declared crops; applicant may re-apply for a lower limit.",
        "Documents incomplete: land lease agreement not submitted.",
    ])


def seed(model):
    sql = ["-- Seed data generated by ml/generate_and_train.py (synthetic, for demonstration)",
           "BEGIN TRANSACTION;"]
    sql.append(ins("region", ["region_id", "region_name", "division", "agro_zone"], REGIONS))
    sql.append(ins("bank", ["bank_id", "bank_name", "short_name", "bank_type"], BANKS))
    sql.append(ins("scheme", ["scheme_id", "scheme_code", "scheme_name", "max_amount", "interest_rate",
                              "govt_guarantee_pct", "sla_days"], SCHEMES))
    sql.append(ins("animal_type", ["animal_type_id", "animal_name", "unit_value"], ANIMALS))
    sql.append(ins("crop", ["crop_id", "crop_name", "season"], CROPS))
    # settings first: the credit-limit trigger reads them while loan applications are inserted
    sql.append(ins("app_meta", ["meta_key", "meta_value"], [
        ("seed_date", SEED_DATE.isoformat()), ("model_version", MODEL_VERSION),
        ("credit_limit_income_multiple", str(CREDIT_LIMIT_MULTIPLE)), ("credit_limit_ceiling", str(CREDIT_LIMIT_CEILING))]))
    rng2 = np.random.default_rng(11)   # separate streams so adding these does not change the farmers above
    rnd2 = random.Random(11)

    branches, officers, branch_of = [], [], {}
    bid = oid = 0
    for rid, rname, *_ in REGIONS:
        for bank in REGION_BANKS[rid]:
            n_br = 2 if bank in (1, 5) else 1
            for k in range(n_br):
                bid += 1
                bname = f"{rname} {BRANCH_SUFFIX[(rid + k + bank) % len(BRANCH_SUFFIX)]}"
                ifsc = f"{BANKS[bank - 1][2][:4].upper():X<4}0{rid:02d}{bid:04d}"
                branches.append((bid, bank, rid, bname, ifsc))
                branch_of.setdefault(rid, []).append((bid, bank))
                for d in ["Field Officer (Agri)", "Branch Manager"]:
                    oid += 1
                    officers.append((oid, bid, f"{random.choice(OFFICER_FIRST)} {random.choice(SURNAMES[:20])}", d))
    sql.append(ins("branch", ["branch_id", "bank_id", "region_id", "branch_name", "ifsc"], branches))
    sql.append(ins("officer", ["officer_id", "branch_id", "officer_name", "designation"], officers))
    officials = [("UP-AGRI-001", f"{rnd2.choice(OFFICER_FIRST)} {rnd2.choice(SURNAMES[:20])}",
                  "Director of Agriculture, Uttar Pradesh", None)]
    for rid, rname, *_ in REGIONS:
        officials.append((f"UP-DAO-{rid:02d}", f"{rnd2.choice(OFFICER_FIRST)} {rnd2.choice(SURNAMES[:20])}",
                          f"District Agriculture Officer, {rname}", rid))
    sql.append(ins("govt_official", ["official_id", "official_name", "designation", "region_id"], officials))
    officer_by_branch = {}
    for o in officers:
        officer_by_branch.setdefault(o[1], []).append(o[0])

    farmers, lands, stock, exloans, apps, acrops, risks, decisions, notices = [], [], [], [], [], [], [], [], []
    older = []   # earlier, already-approved loans: shows one farmer holding several loans under one limit
    phones, fid, lid, eid, nid = set(), 0, 0, 0, 0
    purposes = {1: "Crop production (seeds, fertiliser, labour)", 2: "Purchase of milch animals",
                3: "Solar irrigation pump installation", 4: "Purchase of tractor / power tiller",
                5: "Post-harvest storage / warehouse"}
    tenure = {1: 12, 2: 60, 3: 60, 4: 84, 5: 84}
    for rid, rname, div, zone in REGIONS:
        for _ in range(int(rng.integers(105, 135))):
            fid += 1
            p = make_profile(zone)
            limit = int(min(p["income"] * CREDIT_LIMIT_MULTIPLE, CREDIT_LIMIT_CEILING))
            p["amount"] = min(p["amount"], limit // 1000 * 1000)   # every request respects the limit
            gender = "Female" if rng.random() < .18 else "Male"
            muslim = rng.random() < .16
            males, females, surs = (M_MALE, M_FEMALE, M_SURNAMES) if muslim else (MALE, FEMALE, SURNAMES)
            first = random.choice(females if gender == "Female" else males)
            sur = random.choice(surs)
            if gender == "Female" and not muslim and rng.random() < .5:
                name = f"{first} Devi"
            elif gender == "Female" and muslim and rng.random() < .4:
                name = f"{first} Bano"
            else:
                name = f"{first} {sur}"
            father = f"{random.choice(males)} {sur}"
            while True:
                ph = str(int(rng.integers(6, 10))) + "".join(str(int(d)) for d in rng.integers(0, 10, 9))
                if ph not in phones:
                    phones.add(ph)
                    break
            dob = SEED_DATE - dt.timedelta(days=int(rng.integers(24 * 365, 66 * 365)))
            cat = rng.choice(["General", "OBC", "SC", "ST"], p=[.2, .5, .27, .03])
            applied = SEED_DATE - dt.timedelta(days=int(rng.integers(0, 75)))
            reg = applied - dt.timedelta(days=int(rng.integers(0, 3)))
            farmers.append((fid, name, father, gender, dob.isoformat(), f"{int(rng.integers(1000, 9999))}",
                            ph, random.choice(VILLAGES), rid, cat, p["income"], p["family"], None, reg.isoformat()))
            for k, pl in enumerate(p["plots"]):
                lid += 1
                lands.append((lid, fid, f"{int(rng.integers(10, 999))}/{k + 1}", pl["area"], pl["ownership"], pl["irrigation"]))
            for a, c in p["livestock"].items():
                stock.append((fid, a, c))
            for e in p["existing"]:
                eid += 1
                exloans.append((eid, fid, e["lender"], e["outstanding"], e["overdue"]))

            # application
            app_id = fid
            choices = branch_of[rid]
            weights = [3 if b in (1, 5) else 2 for _, b in choices]
            br, bank = random.choices(choices, weights=weights)[0]
            sch = SCHEMES[p["scheme"] - 1]
            deadline = applied + dt.timedelta(days=sch[6])
            apps.append((app_id, fid, br, p["scheme"], p["amount"], purposes[p["scheme"]],
                         tenure[p["scheme"]], applied.isoformat(), deadline.isoformat()))
            tot = sum(x["area"] for x in p["plots"])
            crop_pool = random.sample([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], k=int(rng.integers(1, 4)))
            for c in crop_pool:
                acrops.append((app_id, c, round(max(.1, tot / len(crop_pool)), 2)))

            f = features(p)
            s, band, path = score(model, f)
            risks.append((app_id, MODEL_VERSION, s, band, json.dumps(path, ensure_ascii=False), applied.isoformat()))

            room = limit - p["amount"]
            if rng2.random() < .22 and room >= 20_000:
                amt = int(min(300_000, room * rng2.uniform(.4, 1.0)) // 1000 * 1000)
                if amt >= 10_000:
                    older.append(dict(fid=fid, br=br, p=p, amount=amt, farmer_idx=len(farmers) - 1,
                                      applied=SEED_DATE - dt.timedelta(days=int(rng2.integers(150, 330)))))

            beh = BANK_BEHAVIOUR[bank]
            age = (SEED_DATE - applied).days
            p_pend = beh["pend_high"] if band == "High" else beh["pend"]
            if age < sch[6]:
                p_pend = max(p_pend, .55 - age / sch[6] * .4)
            if age <= 1 or rng.random() < p_pend:
                if (SEED_DATE > deadline) and rng.random() < .35:
                    nid += 1
                    sent = min(SEED_DATE, deadline + dt.timedelta(days=int(rng.integers(1, 10))))
                    notices.append((nid, app_id, f"Application #{app_id} is pending beyond the {sch[6]}-day deadline. "
                                                 f"Decide and record reasons within 7 days.", sent.isoformat(), 0))
                continue
            approve = rng.random() < beh["approve"][band] and f["max_overdue_months"] < 6
            sla = sch[6]
            delay = int(rng.integers(sla + 1, sla + 25)) if rng.random() < beh["late"] else int(rng.integers(2, sla + 1))
            decided = min(SEED_DATE, applied + dt.timedelta(days=delay))
            officer = officer_by_branch[br][0 if p["amount"] < 300_000 else 1]
            biased = beh["approve"]["High"] < .4
            if approve:
                sanctioned = int(round(p["amount"] * float(rng.choice([1, 1, 1, .9, .8])), -3))
                decisions.append((app_id, officer, "Approved", approve_reason(p, f, band, p["scheme"], sanctioned),
                                  sanctioned, decided.isoformat()))
            else:
                decisions.append((app_id, officer, "Rejected", reject_reason(p, f, band, biased), None, decided.isoformat()))

    next_id = fid
    for o in older:
        next_id += 1
        q = dict(o["p"], amount=o["amount"], scheme=1)
        fo = features(q)
        s_, band_, path_ = score(model, fo)
        applied_o = o["applied"]
        apps.append((next_id, o["fid"], o["br"], 1, o["amount"], purposes[1], tenure[1],
                     applied_o.isoformat(), (applied_o + dt.timedelta(days=SCHEMES[0][6])).isoformat()))
        acrops.append((next_id, rnd2.choice([1, 2, 4, 5]), round(max(.1, sum(x["area"] for x in q["plots"])), 2)))
        risks.append((next_id, MODEL_VERSION, s_, band_, json.dumps(path_, ensure_ascii=False), applied_o.isoformat()))
        decisions.append((next_id, officer_by_branch[o["br"]][0], "Approved", approve_reason(q, fo, band_, 1, o["amount"]),
                          o["amount"], (applied_o + dt.timedelta(days=int(rng2.integers(3, 13)))).isoformat()))
        row = list(farmers[o["farmer_idx"]])   # registered before the first loan
        row[13] = min(row[13], (applied_o - dt.timedelta(days=int(rng2.integers(1, 4)))).isoformat())
        farmers[o["farmer_idx"]] = tuple(row)

    sql.append(ins("farmer", ["farmer_id", "full_name", "father_name", "gender", "dob", "aadhaar_last4", "phone",
                              "village", "region_id", "social_category", "annual_income", "family_size", "photo",
                              "registered_on"], farmers))
    sql.append(ins("land_holding", ["land_id", "farmer_id", "khasra_no", "area_acres", "ownership", "irrigation"], lands))
    sql.append(ins("livestock_holding", ["farmer_id", "animal_type_id", "head_count"], stock))
    sql.append(ins("existing_loan", ["existing_loan_id", "farmer_id", "lender_name", "outstanding_amount",
                                     "overdue_months"], exloans))
    sql.append(ins("loan_application", ["application_id", "farmer_id", "branch_id", "scheme_id", "amount_requested",
                                        "purpose", "tenure_months", "applied_on", "deadline"], apps))
    sql.append(ins("application_crop", ["application_id", "crop_id", "area_acres"], acrops))
    sql.append(ins("risk_assessment", ["application_id", "model_version", "risk_score", "risk_band",
                                       "decision_path", "assessed_on"], risks))
    sql.append(ins("loan_decision", ["application_id", "officer_id", "decision", "reason", "sanctioned_amount",
                                     "decided_on"], decisions))
    sql.append(ins("govt_notice", ["notice_id", "application_id", "message", "sent_on", "acknowledged"], notices))
    sql.append("COMMIT;")
    (OUT_DATA / "seed.sql").write_text("\n".join(sql), encoding="utf-8")
    bands = {}
    for r in risks:
        bands[r[3]] = bands.get(r[3], 0) + 1
    print(f"Seed: {len(farmers)} farmers ({len(older)} with an earlier approved loan), {len(apps)} applications, "
          f"{len(officials)} govt officials, {len(branches)} branches, {len(decisions)} decisions, "
          f"{len(apps) - len(decisions)} pending, {len(notices)} notices, bands={bands}")


if __name__ == "__main__":
    OUT_DATA.mkdir(parents=True, exist_ok=True)
    m = train()
    seed(m)
