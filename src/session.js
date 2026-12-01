// Who is signed in (demo sign-in by ID, kept for this browser tab only).
import { useEffect, useState } from 'react';
import { one } from './db.js';

const KEY = 'krishinyay-session';
const listeners = new Set();

export const fmtFarmerId = (id) => `F-${String(id).padStart(4, '0')}`;
export const fmtOfficerId = (id) => `BO-${String(id).padStart(4, '0')}`;
const digits = (s) => Number(String(s).replace(/\D/g, '')) || 0;

export function getSession() {
  try { return JSON.parse(sessionStorage.getItem(KEY)) || null; } catch { return null; }
}
function setSession(s) {
  if (s) sessionStorage.setItem(KEY, JSON.stringify(s)); else sessionStorage.removeItem(KEY);
  listeners.forEach((fn) => fn(s));
}
export const signOut = () => setSession(null);

export function useSession() {
  const [s, set] = useState(getSession);
  useEffect(() => { listeners.add(set); return () => listeners.delete(set); }, []);
  return s;
}

// Each sign-in checks the ID against its table. Returns an error message, or '' on success.
export function signIn(role, rawId) {
  const raw = String(rawId || '').trim();
  if (!raw) return 'Please enter your ID.';
  if (role === 'farmer') {
    if (!/^(f-?)?\d{1,6}$/i.test(raw)) return 'Farmer IDs look like F-0153.';
    const f = one('SELECT farmer_id FROM farmer WHERE farmer_id = :id', { ':id': digits(raw) });
    if (!f) return `No farmer found with ID ${raw.toUpperCase()}.`;
    setSession({ role, id: f.farmer_id });
    return '';
  }
  if (role === 'bank') {
    if (!/^(bo-?)?\d{1,6}$/i.test(raw)) return 'Bank officer IDs look like BO-0012.';
    const o = one('SELECT officer_id FROM officer WHERE officer_id = :id', { ':id': digits(raw) });
    if (!o) return `No bank officer found with ID ${raw.toUpperCase()}.`;
    setSession({ role, id: o.officer_id });
    return '';
  }
  if (role === 'govt') {
    const g = one('SELECT official_id FROM govt_official WHERE official_id = :id', { ':id': raw.toUpperCase() });
    if (!g) return `No government official found with ID ${raw.toUpperCase()}.`;
    setSession({ role, id: g.official_id });
    return '';
  }
  return 'Unknown role.';
}

// Used right after a new farmer registers.
export const signInFarmer = (farmerId) => setSession({ role: 'farmer', id: farmerId });
