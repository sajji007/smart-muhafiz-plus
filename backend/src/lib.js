// Shared helpers: errors, validation, crypto, database, rate limits, audit.
export class Fail extends Error { constructor(status, code, extra) { super(code); this.status = status; this.code = code; this.extra = extra; } }
export const bad = (code) => { throw new Fail(400, code); };
export const deny = (code = 'forbidden') => { throw new Fail(403, code); };
export const missing = () => { throw new Fail(404, 'not_found'); };
export const MIN = 60e3, HOUR = 3600e3, DAY = 86400e3;

export const id = () => crypto.randomUUID();
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
export { b64, unb64 };
export const token = () => b64(crypto.getRandomValues(new Uint8Array(32)));
export const sha = async (s) => b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
/** Easy-to-read code without 0/O/1/I/L. */
export function code(n) {
  const abc = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; let out = '';
  while (out.length < n) for (const x of crypto.getRandomValues(new Uint8Array(n * 2))) if (x < 248 && out.length < n) out += abc[x % 31];
  return out;
}
const pepper = (env, s) => new TextEncoder().encode(`${env.PEPPER}|${s}`);
async function derive(env, password, salt, rounds) {
  const key = await crypto.subtle.importKey('raw', pepper(env, password), 'PBKDF2', false, ['deriveBits']);
  return crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: rounds }, key, 256);
}
export async function hashPassword(env, password) {
  if (!env.PEPPER || env.PEPPER.length < 16) throw new Fail(503, 'server_not_configured');
  const rounds = Number(env.PASSWORD_HASH_ITERATIONS) || 100000, salt = crypto.getRandomValues(new Uint8Array(16));
  return `${rounds}$${b64(salt)}$${b64(await derive(env, password, salt, rounds))}`;
}
export async function checkPassword(env, password, stored) {
  const [r, s, h] = (stored || `${Number(env.PASSWORD_HASH_ITERATIONS) || 100000}$AAAAAAAAAAAAAAAAAAAAAA$x`).split('$');
  const got = b64(await derive(env, password, unb64(s), Number(r)));
  let diff = got.length ^ h.length;
  for (let i = 0; i < got.length; i++) diff |= got.charCodeAt(i) ^ (h.charCodeAt(i) || 0);
  return diff === 0;
}

export const str = (v, max, field, { min = 1, optional = false } = {}) => {
  if (v === undefined || v === null || v === '') return optional ? null : bad(`${field}_required`);
  if (typeof v !== 'string') bad(`${field}_invalid`);
  const s = v.trim().replace(/[\u0000-\u0008\u000b-\u001f\u202a-\u202e\u2066-\u2069]/g, '');
  if (s.length < min || s.length > max) bad(`${field}_invalid`);
  return s;
};
export const num = (v, lo, hi, field) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : bad(`${field}_invalid`));
export const int = (v, lo, hi, field) => Math.round(num(v, lo, hi, field));
export const one = (v, list, field) => (list.includes(v) ? v : bad(`${field}_invalid`));
export const hhmm = (v, field) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(v || '') ? v : bad(`${field}_invalid`));
export const daysOf = (v) => (v === undefined ? '1111111' : /^[01]{7}$/.test(v) && v !== '0000000' ? v : bad('days_invalid'));
export const uuid = (v, field) => (/^[0-9a-f-]{36}$/i.test(v || '') ? v.toLowerCase() : bad(`${field}_invalid`));
export const image = (v) => (v == null || v === '' ? null : typeof v === 'string' && v.length <= 60000 && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(v) ? v : bad('image_invalid'));
export const phone = (v) => {
  let p = String(v || '').replace(/[\s()-]/g, '');
  if (/^03\d{9}$/.test(p)) p = '+92' + p.slice(1); else if (/^00\d+$/.test(p)) p = '+' + p.slice(2); else if (/^92\d{10}$/.test(p)) p = '+' + p;
  return /^\+[1-9]\d{7,14}$/.test(p) ? p : bad('phone_invalid');
};
/** People sign in with a mobile number; children with a user name. */
export const loginName = (v) => { const s = String(v || '').trim().toLowerCase(); return /^[a-z][a-z0-9._]{3,23}$/.test(s) ? s : phone(s); };
export const password = (v) => (typeof v === 'string' && v.length >= 8 && v.length <= 100 ? v : bad('password_short'));
export const J = (s, d) => { try { return JSON.parse(s); } catch { return d; } };

export function database(d1) {
  const p = (sql, a) => d1.prepare(sql).bind(...a);
  return {
    p: (sql, ...a) => p(sql, a), one: (sql, ...a) => p(sql, a).first(), all: async (sql, ...a) => (await p(sql, a).all()).results,
    run: async (sql, ...a) => (await p(sql, a).run()).meta.changes, batch: (list) => (list.length ? d1.batch(list) : []),
  };
}
export async function limit(c, key, max, windowMs) {
  const r = await c.db.one(`INSERT INTO rate (key,n,reset_at) VALUES (?1,1,?2) ON CONFLICT(key) DO UPDATE SET
    n = CASE WHEN reset_at <= ?3 THEN 1 ELSE n + 1 END, reset_at = CASE WHEN reset_at <= ?3 THEN ?2 ELSE reset_at END RETURNING n, reset_at`, key, c.now + windowMs, c.now);
  if (r.n > max) throw new Fail(429, 'too_many_requests', { retry_s: Math.ceil((r.reset_at - c.now) / 1000) });
}
export const audit = (c, action, family_id = null, detail = '') => c.db.run('INSERT INTO audit (ts,actor_kind,actor_id,family_id,action,detail) VALUES (?,?,?,?,?,?)',
  c.now, c.staff ? 'staff' : c.user ? 'user' : 'system', c.staff?.id || c.user?.id || '-', family_id, action, String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 500));
export async function setting(c, key) {
  c.settings ??= Object.fromEntries((await c.db.all('SELECT key,value FROM settings')).map((r) => [r.key, J(r.value, null)]));
  return c.settings[key];
}
export async function flag(c, key) {
  c.flags ??= Object.fromEntries((await c.db.all('SELECT key,enabled FROM flags')).map((r) => [r.key, !!r.enabled]));
  return c.flags[key] !== false;
}
/** Next time (ms) that HH:MM on an allowed weekday (days[0] = Sunday) comes after `after`, in the family's time zone. */
export function nextAt(time, days, tz, after) {
  const [h, m] = time.split(':').map(Number), off = tz * MIN, start = Math.floor((after + off) / DAY) * DAY;
  for (let i = 0; i < 9; i++) { const t = start + i * DAY + h * HOUR + m * MIN; if (t - off > after && days[new Date(t).getUTCDay()] === '1') return t - off; }
  return null;
}
export const clock = (ts, tz) => { const d = new Date(ts + tz * MIN), h = d.getUTCHours(); return `${h % 12 || 12}:${String(d.getUTCMinutes()).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
export const metres = (a, b, c, d) => {
  const r = Math.PI / 180, x = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2;
  return 12742000 * Math.asin(Math.min(1, Math.sqrt(x)));
};
