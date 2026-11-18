import { useEffect, useState } from 'react';
import { subscribe, getVersion } from './db.js';

export function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function addDays(iso, n) {
  const d = new Date(iso + 'T00:00:00');
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function daysBetween(a, b) {
  return Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 86400000);
}
export const inr = (n) => (n == null ? '—' : '₹' + Math.round(n).toLocaleString('en-IN'));
export const inrShort = (n) => {
  if (n == null) return '—';
  if (n >= 1e7) return '₹' + (n / 1e7).toFixed(2) + ' Cr';
  if (n >= 1e5) return '₹' + (n / 1e5).toFixed(2) + ' L';
  return inr(n);
};
export const pct = (a, b) => (b ? Math.round((a / b) * 100) : null);
export function fmtDate(iso) {
  if (!iso) return '—';
  return new Date(iso + 'T00:00:00').toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}
export function age(dob) {
  return Math.floor(daysBetween(dob, todayISO()) / 365.25);
}

// Re-render a component whenever the database changes.
export function useDbVersion() {
  const [v, setV] = useState(getVersion());
  useEffect(() => subscribe(setV), []);
  return v;
}

export function deadlineInfo(app) {
  const t = todayISO();
  if (app.status !== 'Pending') {
    const late = app.decided_on > app.deadline;
    return { label: late ? `Decided ${daysBetween(app.deadline, app.decided_on)}d late` : 'Decided on time', tone: late ? 'warn' : 'ok' };
  }
  const left = daysBetween(t, app.deadline);
  if (left < 0) return { label: `Overdue by ${-left}d`, tone: 'bad', overdue: true };
  if (left <= 3) return { label: `${left}d left`, tone: 'warn' };
  return { label: `${left}d left`, tone: 'neutral' };
}
