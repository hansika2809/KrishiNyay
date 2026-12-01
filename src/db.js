// In-browser relational database (SQLite compiled to WebAssembly via sql.js).
// The same schema.sql would run unchanged on a server SQLite / (with minor
// type changes) PostgreSQL. The database file is persisted in IndexedDB so
// that applications and decisions survive a page reload.
import initSqlJs from 'sql.js';
import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url';
import { todayISO } from './util.js';

let db = null;
let version = 0;
const listeners = new Set();

const IDB_NAME = 'krishinyay';
const IDB_STORE = 'db';
const IDB_KEY = 'main-v6-login'; // bump when seed data changes

function idb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(IDB_STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function idbGet() {
  try {
    const d = await idb();
    return await new Promise((res, rej) => {
      const r = d.transaction(IDB_STORE).objectStore(IDB_STORE).get(IDB_KEY);
      r.onsuccess = () => res(r.result || null);
      r.onerror = () => rej(r.error);
    });
  } catch { return null; }
}
async function idbPut(bytes) {
  try {
    const d = await idb();
    await new Promise((res, rej) => {
      const tx = d.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(bytes, IDB_KEY);
      tx.oncomplete = res; tx.onerror = () => rej(tx.error);
    });
  } catch { /* storage unavailable: app still works for this session */ }
}
async function idbClear() {
  try {
    const d = await idb();
    await new Promise((res) => {
      const tx = d.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(IDB_KEY);
      tx.oncomplete = res; tx.onerror = res;
    });
  } catch { /* ignore */ }
}

let SQL = null;
async function fresh() {
  const [schema, seed] = await Promise.all([
    fetch('/data/schema.sql').then((r) => r.text()),
    fetch('/data/seed.sql').then((r) => r.text()),
  ]);
  const d = new SQL.Database();
  d.exec(schema);
  d.exec(seed);
  shiftDates(d);
  return d;
}

// Seed data is generated for a fixed date; move every date so the demo is
// always "live" relative to today.
function shiftDates(d) {
  const seedDate = d.exec("SELECT meta_value FROM app_meta WHERE meta_key='seed_date'")[0].values[0][0];
  const days = Math.round((new Date(todayISO()) - new Date(seedDate)) / 86400000);
  if (!days) return;
  const m = `${days >= 0 ? '+' : ''}${days} days`;
  d.exec(`
    UPDATE farmer           SET registered_on = date(registered_on, '${m}');
    UPDATE loan_application SET applied_on = date(applied_on, '${m}'), deadline = date(deadline, '${m}');
    UPDATE risk_assessment  SET assessed_on = date(assessed_on, '${m}');
    UPDATE loan_decision    SET decided_on = date(decided_on, '${m}');
    UPDATE govt_notice      SET sent_on = date(sent_on, '${m}');
    UPDATE app_meta SET meta_value = '${todayISO()}' WHERE meta_key = 'seed_date';
  `);
}

export async function initDb() {
  SQL = await initSqlJs({ locateFile: () => wasmUrl });
  const saved = await idbGet();
  if (saved) {
    db = new SQL.Database(saved);
    shiftDates(db);
  } else {
    db = await fresh();
  }
  db.exec('PRAGMA foreign_keys = ON;');
  await idbPut(db.export());
  return db;
}

export async function resetDb() {
  await idbClear();
  db = await fresh();
  db.exec('PRAGMA foreign_keys = ON;');
  await idbPut(db.export());
  bump();
}

export function query(sql, params = {}) {
  const stmt = db.prepare(sql);
  try {
    stmt.bind(params);
    const rows = [];
    while (stmt.step()) rows.push(stmt.getAsObject());
    return rows;
  } finally {
    stmt.free();
  }
}
export const one = (sql, params) => query(sql, params)[0] || null;

// Raw result (columns + values) for the SQL console.
export function rawExec(sql) {
  return db.exec(sql);
}

export function run(sql, params = {}) {
  db.run(sql, params);
  return one('SELECT last_insert_rowid() AS id').id;
}

export function transaction(fn) {
  db.exec('BEGIN');
  try {
    const r = fn();
    db.exec('COMMIT');
    commit();
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

let saveTimer = null;
export function commit() {
  bump();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => idbPut(db.export()), 300);
}
function bump() {
  version += 1;
  listeners.forEach((l) => l(version));
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
export const getVersion = () => version;

export function exportFile() {
  return db.export();
}
