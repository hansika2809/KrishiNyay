import { useMemo, useState } from 'react';
import { query, one } from '../db.js';
import { submitApplication } from '../queries.js';
import { inr, fmtDate, useDbVersion, deadlineInfo } from '../util.js';
import { Section, Tabs, StatusPill, Tone, Empty } from '../components/ui.jsx';
import Avatar from '../components/Avatar.jsx';

const PURPOSE = {
  1: 'Crop production (seeds, fertiliser, labour)', 2: 'Purchase of milch animals',
  3: 'Solar irrigation pump installation', 4: 'Purchase of tractor / power tiller', 5: 'Post-harvest storage / warehouse',
};
const TENURE = { 1: 12, 2: 60, 3: 60, 4: 84, 5: 84 };

const blank = () => ({
  full_name: '', father_name: '', gender: 'Male', dob: '', aadhaar: '', phone: '', village: '', region_id: 1,
  social_category: 'OBC', annual_income: '', family_size: 5, photo: null,
  land: [{ khasra_no: '', area_acres: '', ownership: 'Owned', irrigation: 'Tubewell' }],
  livestock: {}, loans: [],
  scheme_id: 1, amount_requested: '', purpose: PURPOSE[1], tenure_months: 12, bank_id: '', branch_id: '',
  crops: [{ crop_id: 1, area_acres: '' }],
});

const rnd = () => String(Math.floor(6e9 + Math.random() * 3.99e9));
const SAMPLES = {
  poor: () => ({
    ...blank(), full_name: 'Sunita Devi', father_name: 'Ram Lakhan Nishad', gender: 'Female', dob: '1986-04-12',
    aadhaar: '458712349087', phone: rnd(), village: 'Haidergarh', region_id: 2, social_category: 'SC',
    annual_income: 58000, family_size: 6,
    land: [{ khasra_no: '214/3', area_acres: 1.4, ownership: 'Sharecropped', irrigation: 'Rainfed' }],
    livestock: { 3: 2 }, loans: [{ lender_name: 'Village moneylender', outstanding_amount: 25000, overdue_months: 0 }],
    scheme_id: 1, amount_requested: 120000, purpose: PURPOSE[1], tenure_months: 12,
    crops: [{ crop_id: 1, area_acres: 0.8 }, { crop_id: 4, area_acres: 0.6 }],
  }),
  rich: () => ({
    ...blank(), full_name: 'Rajendra Singh', father_name: 'Mahavir Singh', gender: 'Male', dob: '1975-09-02',
    aadhaar: '903412786655', phone: rnd(), village: 'Malihabad', region_id: 1, social_category: 'General',
    annual_income: 420000, family_size: 5,
    land: [{ khasra_no: '88/1', area_acres: 4.5, ownership: 'Owned', irrigation: 'Tubewell' },
      { khasra_no: '91/2', area_acres: 2, ownership: 'Owned', irrigation: 'Canal' }],
    livestock: { 1: 2, 2: 3 }, loans: [],
    scheme_id: 1, amount_requested: 250000, purpose: PURPOSE[1], tenure_months: 12,
    crops: [{ crop_id: 1, area_acres: 4 }, { crop_id: 5, area_acres: 2.5 }],
  }),
};

function resizePhoto(file) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const s = 220;
      const c = document.createElement('canvas');
      c.width = s; c.height = s;
      const side = Math.min(img.width, img.height);
      c.getContext('2d').drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, s, s);
      resolve(c.toDataURL('image/jpeg', 0.82));
    };
    img.src = URL.createObjectURL(file);
  });
}

const STEPS = ['Personal details', 'Land & livestock', 'Existing loans', 'Loan request', 'Review & submit'];

function F({ label, children, hint }) {
  return <label className="field"><span>{label}</span>{children}{hint && <em className="hint">{hint}</em>}</label>;
}

function ApplyForm({ onDone }) {
  const [step, setStep] = useState(0);
  const [form, setForm] = useState(blank());
  const [err, setErr] = useState('');
  const set = (k, val) => setForm((f) => ({ ...f, [k]: val }));
  const regions = useMemo(() => query('SELECT * FROM region ORDER BY region_name'), []);
  const animals = useMemo(() => query('SELECT * FROM animal_type'), []);
  const crops = useMemo(() => query('SELECT * FROM crop ORDER BY crop_name'), []);
  const schemes = useMemo(() => query('SELECT * FROM scheme'), []);
  const bankOpts = useMemo(() => query(`SELECT DISTINCT b.bank_id, b.bank_name FROM bank b JOIN branch br ON br.bank_id=b.bank_id
      WHERE br.region_id=:r ORDER BY b.bank_name`, { ':r': Number(form.region_id) }), [form.region_id]);
  const branchOpts = useMemo(() => (form.bank_id ? query('SELECT * FROM branch WHERE bank_id=:b AND region_id=:r',
    { ':b': Number(form.bank_id), ':r': Number(form.region_id) }) : []), [form.bank_id, form.region_id]);
  const scheme = schemes.find((s) => s.scheme_id === Number(form.scheme_id));

  const listSet = (key, i, k, val) => setForm((f) => ({ ...f, [key]: f[key].map((x, j) => (j === i ? { ...x, [k]: val } : x)) }));
  const listAdd = (key, item) => setForm((f) => ({ ...f, [key]: [...f[key], item] }));
  const listDel = (key, i) => setForm((f) => ({ ...f, [key]: f[key].filter((_, j) => j !== i) }));

  function validate(s) {
    if (s === 0) {
      if (!form.full_name || !form.father_name || !form.dob || !form.village) return 'Please fill name, father/husband name, date of birth and village.';
      if (!/^\d{12}$/.test(form.aadhaar)) return 'Aadhaar must be 12 digits (only the last 4 are stored).';
      if (!/^[6-9]\d{9}$/.test(form.phone)) return 'Enter a valid 10-digit mobile number.';
      if (one('SELECT 1 AS x FROM farmer WHERE phone=:p', { ':p': form.phone })) return 'This mobile number is already registered. Use “Track application”.';
      if (!(Number(form.annual_income) > 0)) return 'Enter annual household income.';
    }
    if (s === 1) {
      if (!form.land.length) return 'Add at least one land plot (owned, leased or sharecropped).';
      if (form.land.some((l) => !l.khasra_no || !(Number(l.area_acres) > 0))) return 'Each plot needs a khasra number and area.';
      if (new Set(form.land.map((l) => l.khasra_no)).size !== form.land.length) return 'Khasra numbers must be unique.';
    }
    if (s === 2 && form.loans.some((l) => !l.lender_name || l.outstanding_amount === '')) return 'Complete or remove each existing loan row.';
    if (s === 3) {
      if (!(Number(form.amount_requested) > 0)) return 'Enter loan amount.';
      if (Number(form.amount_requested) > scheme.max_amount) return `Maximum for ${scheme.scheme_code} is ${inr(scheme.max_amount)}.`;
      if (!form.branch_id) return 'Choose a bank and branch.';
      if (new Set(form.crops.map((c) => String(c.crop_id))).size !== form.crops.length) return 'Each crop can be listed once.';
      if (form.crops.some((c) => !(Number(c.area_acres) > 0))) return 'Enter area for each crop.';
    }
    return '';
  }
  function next() {
    const e = validate(step);
    setErr(e);
    if (!e) setStep(step + 1);
  }
  function submit() {
    for (let s = 0; s < 4; s += 1) { const e = validate(s); if (e) { setErr(e); setStep(s); return; } }
    try {
      onDone(submitApplication(form));
    } catch (e) { setErr(String(e.message || e)); }
  }

  const branchName = branchOpts.find((b) => b.branch_id === Number(form.branch_id))?.branch_name;
  const bankName = bankOpts.find((b) => b.bank_id === Number(form.bank_id))?.bank_name;

  return (
    <Section title="Apply for an agricultural loan" right={
      <div className="row-gap">
        <span className="muted small">Demo:</span>
        <button className="btn ghost sm" onClick={() => { setForm(SAMPLES.poor()); setErr(''); }}>Fill sample · sharecropper</button>
        <button className="btn ghost sm" onClick={() => { setForm(SAMPLES.rich()); setErr(''); }}>Fill sample · land owner</button>
      </div>}>
      <ol className="stepper">
        {STEPS.map((s, i) => <li key={s} className={i === step ? 'on' : i < step ? 'done' : ''} onClick={() => i < step && setStep(i)}><span>{i < step ? '✓' : i + 1}</span>{s}</li>)}
      </ol>

      {step === 0 && (
        <div className="form-grid">
          <div className="photo-pick">
            <Avatar id={7} gender={form.gender} photo={form.photo} size={110} />
            <label className="btn sm">
              {form.photo ? 'Change photo' : 'Upload photo'}
              <input type="file" accept="image/*" hidden onChange={async (e) => e.target.files[0] && set('photo', await resizePhoto(e.target.files[0]))} />
            </label>
          </div>
          <F label="Full name"><input value={form.full_name} onChange={(e) => set('full_name', e.target.value)} /></F>
          <F label="Father’s / husband’s name"><input value={form.father_name} onChange={(e) => set('father_name', e.target.value)} /></F>
          <F label="Gender"><select value={form.gender} onChange={(e) => set('gender', e.target.value)}><option>Male</option><option>Female</option><option>Other</option></select></F>
          <F label="Date of birth"><input type="date" value={form.dob} onChange={(e) => set('dob', e.target.value)} /></F>
          <F label="Aadhaar number" hint="Only the last 4 digits are stored"><input inputMode="numeric" maxLength={12} value={form.aadhaar} onChange={(e) => set('aadhaar', e.target.value.replace(/\D/g, ''))} /></F>
          <F label="Mobile number"><input inputMode="numeric" maxLength={10} value={form.phone} onChange={(e) => set('phone', e.target.value.replace(/\D/g, ''))} /></F>
          <F label="Village"><input value={form.village} onChange={(e) => set('village', e.target.value)} /></F>
          <F label="District"><select value={form.region_id} onChange={(e) => setForm((f) => ({ ...f, region_id: Number(e.target.value), bank_id: '', branch_id: '' }))}>{regions.map((r) => <option key={r.region_id} value={r.region_id}>{r.region_name}</option>)}</select></F>
          <F label="Social category"><select value={form.social_category} onChange={(e) => set('social_category', e.target.value)}>{['General', 'OBC', 'SC', 'ST'].map((c) => <option key={c}>{c}</option>)}</select></F>
          <F label="Annual household income (₹)"><input type="number" value={form.annual_income} onChange={(e) => set('annual_income', e.target.value)} /></F>
          <F label="Family members"><input type="number" min={1} value={form.family_size} onChange={(e) => set('family_size', e.target.value)} /></F>
        </div>
      )}

      {step === 1 && (
        <div>
          <h4 className="sub">Land plots <span className="muted small">· one row per khasra number (1NF: no lists in one cell)</span></h4>
          <table className="tbl form-tbl">
            <thead><tr><th>Khasra no.</th><th>Area (acres)</th><th>Ownership</th><th>Irrigation</th><th /></tr></thead>
            <tbody>
              {form.land.map((l, i) => (
                <tr key={i}>
                  <td><input value={l.khasra_no} onChange={(e) => listSet('land', i, 'khasra_no', e.target.value)} placeholder="e.g. 214/3" /></td>
                  <td><input type="number" step="0.01" value={l.area_acres} onChange={(e) => listSet('land', i, 'area_acres', e.target.value)} /></td>
                  <td><select value={l.ownership} onChange={(e) => listSet('land', i, 'ownership', e.target.value)}><option>Owned</option><option>Leased</option><option>Sharecropped</option></select></td>
                  <td><select value={l.irrigation} onChange={(e) => listSet('land', i, 'irrigation', e.target.value)}><option>Tubewell</option><option>Canal</option><option>Rainfed</option></select></td>
                  <td><button className="btn ghost sm" onClick={() => listDel('land', i)}>Remove</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          <button className="btn sm" onClick={() => listAdd('land', { khasra_no: '', area_acres: '', ownership: 'Owned', irrigation: 'Tubewell' })}>+ Add plot</button>

          <h4 className="sub">Livestock</h4>
          <div className="animal-grid">
            {animals.map((a) => (
              <label key={a.animal_type_id} className="animal">
                <span>{a.animal_name}</span>
                <input type="number" min={0} value={form.livestock[a.animal_type_id] || ''} placeholder="0"
                  onChange={(e) => set('livestock', { ...form.livestock, [a.animal_type_id]: e.target.value })} />
              </label>
            ))}
          </div>
        </div>
      )}

      {step === 2 && (
        <div>
          <p className="muted">List any loans you are currently repaying (bank, cooperative society, moneylender, microfinance). Leave empty if none.</p>
          {form.loans.length > 0 && (
            <table className="tbl form-tbl">
              <thead><tr><th>Lender</th><th>Outstanding (₹)</th><th>Months overdue</th><th /></tr></thead>
              <tbody>
                {form.loans.map((l, i) => (
                  <tr key={i}>
                    <td><input value={l.lender_name} onChange={(e) => listSet('loans', i, 'lender_name', e.target.value)} /></td>
                    <td><input type="number" value={l.outstanding_amount} onChange={(e) => listSet('loans', i, 'outstanding_amount', e.target.value)} /></td>
                    <td><input type="number" min={0} value={l.overdue_months} onChange={(e) => listSet('loans', i, 'overdue_months', e.target.value)} /></td>
                    <td><button className="btn ghost sm" onClick={() => listDel('loans', i)}>Remove</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <button className="btn sm" onClick={() => listAdd('loans', { lender_name: '', outstanding_amount: '', overdue_months: 0 })}>+ Add existing loan</button>
        </div>
      )}

      {step === 3 && (
        <div className="form-grid">
          <F label="Government scheme">
            <select value={form.scheme_id} onChange={(e) => { const s = Number(e.target.value); setForm((f) => ({ ...f, scheme_id: s, purpose: PURPOSE[s], tenure_months: TENURE[s] })); }}>
              {schemes.map((s) => <option key={s.scheme_id} value={s.scheme_id}>{s.scheme_name} ({s.scheme_code})</option>)}
            </select>
          </F>
          <div className="scheme-info">
            Up to <b>{inr(scheme.max_amount)}</b> · {scheme.interest_rate}% p.a. · <b>{scheme.govt_guarantee_pct}% backed by government</b> · bank must decide within <b>{scheme.sla_days} days</b>
          </div>
          <F label="Loan amount (₹)"><input type="number" value={form.amount_requested} onChange={(e) => set('amount_requested', e.target.value)} /></F>
          <F label="Purpose"><input value={form.purpose} onChange={(e) => set('purpose', e.target.value)} /></F>
          <F label="Bank"><select value={form.bank_id} onChange={(e) => setForm((f) => ({ ...f, bank_id: e.target.value, branch_id: '' }))}><option value="">Select bank…</option>{bankOpts.map((b) => <option key={b.bank_id} value={b.bank_id}>{b.bank_name}</option>)}</select></F>
          <F label="Branch"><select value={form.branch_id} onChange={(e) => set('branch_id', e.target.value)} disabled={!form.bank_id}><option value="">Select branch…</option>{branchOpts.map((b) => <option key={b.branch_id} value={b.branch_id}>{b.branch_name}</option>)}</select></F>
          <div className="span-2">
            <h4 className="sub">Crops to be grown with this loan</h4>
            <table className="tbl form-tbl">
              <thead><tr><th>Crop</th><th>Area (acres)</th><th /></tr></thead>
              <tbody>
                {form.crops.map((c, i) => (
                  <tr key={i}>
                    <td><select value={c.crop_id} onChange={(e) => listSet('crops', i, 'crop_id', e.target.value)}>{crops.map((x) => <option key={x.crop_id} value={x.crop_id}>{x.crop_name} · {x.season}</option>)}</select></td>
                    <td><input type="number" step="0.1" value={c.area_acres} onChange={(e) => listSet('crops', i, 'area_acres', e.target.value)} /></td>
                    <td><button className="btn ghost sm" onClick={() => listDel('crops', i)}>Remove</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <button className="btn sm" onClick={() => listAdd('crops', { crop_id: 2, area_acres: '' })}>+ Add crop</button>
          </div>
        </div>
      )}

      {step === 4 && (
        <div className="review">
          <div className="review-head">
            <Avatar id={7} gender={form.gender} photo={form.photo} size={72} />
            <div><h3>{form.full_name}</h3><div className="muted">{form.village}, {regions.find((r) => r.region_id === Number(form.region_id))?.region_name} · 📞 {form.phone}</div></div>
          </div>
          <dl className="kv">
            <dt>Land</dt><dd>{form.land.map((l) => `${l.area_acres} ac (${l.ownership}, ${l.irrigation})`).join('; ')}</dd>
            <dt>Livestock</dt><dd>{Object.entries(form.livestock).filter(([, c]) => Number(c) > 0).map(([a, c]) => `${c} ${animals.find((x) => x.animal_type_id === Number(a)).animal_name}`).join(', ') || 'None'}</dd>
            <dt>Existing loans</dt><dd>{form.loans.length ? form.loans.map((l) => `${l.lender_name}: ${inr(l.outstanding_amount)}`).join('; ') : 'None'}</dd>
            <dt>Income</dt><dd>{inr(form.annual_income)} / year · {form.family_size} family members</dd>
            <dt>Loan</dt><dd><b>{inr(form.amount_requested)}</b> under {scheme.scheme_code} for {form.purpose.toLowerCase()}</dd>
            <dt>Bank</dt><dd>{bankName}, {branchName}</dd>
          </dl>
          <div className="callout">By submitting, your details are saved and assessed by the risk model. The bank must record a decision with reasons within {scheme.sla_days} days. The State Government monitors every application.</div>
        </div>
      )}

      {err && <div className="callout bad">{err}</div>}
      <div className="row-end">
        {step > 0 && <button className="btn ghost" onClick={() => { setErr(''); setStep(step - 1); }}>← Back</button>}
        {step < 4 ? <button className="btn primary" onClick={next}>Continue →</button> : <button className="btn primary" onClick={submit}>Submit application</button>}
      </div>
    </Section>
  );
}

function Track({ initial }) {
  const v = useDbVersion();
  const [q, setQ] = useState(initial || '');
  const apps = useMemo(() => {
    const s = q.trim();
    if (!s) return [];
    return query(`SELECT a.*, f.full_name, f.gender, f.photo, f.farmer_id, s.scheme_name, s.scheme_code, br.branch_name, b.bank_name
        FROM v_application a JOIN farmer f ON f.farmer_id=a.farmer_id JOIN scheme s ON s.scheme_id=a.scheme_id
        JOIN branch br ON br.branch_id=a.branch_id JOIN bank b ON b.bank_id=br.bank_id
       WHERE f.phone = :q OR a.application_id = :id ORDER BY a.applied_on DESC`, { ':q': s, ':id': Number(s) || -1 });
  }, [q, v]);
  return (
    <Section title="Track your application">
      <div className="toolbar"><input className="search wide" placeholder="Enter mobile number or application ID" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      {q && !apps.length && <Empty>No application found for “{q}”.</Empty>}
      {apps.map((a) => {
        const dl = deadlineInfo(a);
        return (
          <div className="track" key={a.application_id}>
            <div className="review-head">
              <Avatar id={a.farmer_id} gender={a.gender} photo={a.photo} size={56} />
              <div style={{ flex: 1 }}><h3>{a.full_name} · #{a.application_id}</h3><div className="muted">{a.scheme_name} · {inr(a.amount_requested)} · {a.bank_name}, {a.branch_name}</div></div>
              <StatusPill status={a.status} />
            </div>
            <ol className="timeline">
              <li className="done"><b>Application submitted</b><span>{fmtDate(a.applied_on)}</span></li>
              <li className="done"><b>Assessed by risk model</b><span>{a.risk_band === 'High' ? 'Priority applicant under scheme guidelines' : 'Standard processing'}</span></li>
              <li className={a.status === 'Pending' ? 'now' : 'done'}><b>Bank review</b><span>Decision due by {fmtDate(a.deadline)} · <Tone tone={dl.tone}>{dl.label}</Tone></span></li>
              <li className={a.status === 'Pending' ? '' : a.status === 'Approved' ? 'done ok' : 'done bad'}>
                <b>{a.status === 'Pending' ? 'Decision' : a.status === 'Approved' ? `Loan granted: ${inr(a.sanctioned_amount)}` : 'Loan rejected'}</b>
                <span>{a.status === 'Pending' ? 'Awaiting bank' : `${fmtDate(a.decided_on)} · “${a.reason}”`}</span>
              </li>
            </ol>
          </div>
        );
      })}
    </Section>
  );
}

export default function FarmerView() {
  const [tab, setTab] = useState('apply');
  const [done, setDone] = useState(null);
  const [trackId, setTrackId] = useState('');
  return (
    <div>
      <div className="page-head">
        <div>
          <div className="eyebrow">Kisan portal</div>
          <h1>Apply for a farm loan, digitally</h1>
          <p className="muted">One form instead of paper forms at every bank. Your application goes straight to the branch you choose, with a fixed deadline the government tracks.</p>
        </div>
      </div>
      <Tabs value={tab} onChange={(t) => { setTab(t); setDone(null); }} tabs={[{ key: 'apply', label: 'New application' }, { key: 'track', label: 'Track application' }]} />
      {tab === 'apply' && !done && <ApplyForm onDone={setDone} />}
      {tab === 'apply' && done && (
        <Section>
          <div className="success">
            <div className="success-icon">✓</div>
            <h2>Application #{done.appId} submitted</h2>
            <p className="muted">Saved to the database and scored by the Random Forest risk model. The branch must decide by <b>{fmtDate(done.deadline)}</b>.</p>
            <div className="success-risk">
              Assessment: <b>{done.band === 'High' ? 'Priority applicant (high need)' : done.band === 'Medium' ? 'Standard review' : 'Low risk'}</b>
              <span className="muted small"> · model score {done.score}/100</span>
            </div>
            <div className="row-gap center">
              <button className="btn primary" onClick={() => { setTrackId(String(done.appId)); setDone(null); setTab('track'); }}>Track this application</button>
              <button className="btn ghost" onClick={() => setDone(null)}>New application</button>
            </div>
          </div>
        </Section>
      )}
      {tab === 'track' && <Track key={trackId} initial={trackId} />}
    </div>
  );
}
