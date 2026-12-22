import { Miniflare, Response as MfResponse } from 'miniflare';
import { build } from 'esbuild';
import { readFileSync, readdirSync } from 'node:fs';
import { randomUUID, generateKeyPairSync } from 'node:crypto';
import assert from 'node:assert/strict';
export const MIN = 60e3, HOUR = 3600e3, DAY = 86400e3, uuid = randomUUID;
export const HOME = { lat: 29.5735, lng: 72.2373 }, SCHOOL = { lat: 29.5835, lng: 72.2473 }; // simulated points, not a real family's
const T0 = Math.floor(Date.now() / DAY) * DAY + 4 * HOUR; // 9:00 AM in Pakistan
const pem = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' });
export async function start({ fcm = false, bindings = {} } = {}) {
  const out = await build({ entryPoints: [new URL('./worker.js', import.meta.url).pathname], bundle: true, format: 'esm', write: false }), pushed = [], kit = { now: T0, pushed, fcmStatus: 200, sendStatus: 200, sent: [], woken: [] };
  const mf = new Miniflare({ modules: true, script: out.outputFiles[0].text, compatibilityDate: '2026-07-01', d1Databases: { DB: 'test' },
    bindings: { PEPPER: 'test-pepper-0123456789', PASSWORD_HASH_ITERATIONS: '1000', ADMIN_SETUP_KEY: 'test-setup-key-0123456789', ...(fcm && { FCM_SERVICE_ACCOUNT: JSON.stringify({ project_id: 'demo', client_email: 'a@demo', private_key: pem }) }), ...bindings },
    outboundService: async (req) => { if (req.url.includes('oauth2')) return MfResponse.json({ access_token: 'tok', expires_in: 3600 }); if (/sms\.test|mail\.test/.test(req.url)) { kit.sent.push({ url: req.url, ...(await req.json()) }); return new MfResponse('{}', { status: kit.sendStatus }); } if (!req.url.includes('messages:send')) { kit.woken.push({ url: req.url, auth: req.headers.get('authorization'), urgency: req.headers.get('urgency') }); return new MfResponse('', { status: kit.fcmStatus === 200 ? 201 : 410 }); } pushed.push(await req.json()); return new MfResponse('{}', { status: kit.fcmStatus }); } });
  const db = await mf.getD1Database('DB'), dir = new URL('../migrations/', import.meta.url);
  for (const f of readdirSync(dir).sort()) { let buf = ''; for (const line of readFileSync(new URL(f, dir), 'utf8').split('\n')) { if (line.startsWith('--')) continue; buf += line + '\n'; if (/;\s*$/.test(line)) { await db.prepare(buf.trim().replace(/;$/, buf.includes('BEGIN') ? ';' : '')).run(); buf = ''; } } }
  const call = async (method, path, { token, body, headers = {}, status = 200, raw } = {}) => {
    const r = await mf.dispatchFetch(`https://app.test/api${path}`, { method, headers: { 'x-now': String(kit.now), 'x-sm': '1', origin: 'https://localhost', 'cf-connecting-ip': kit.ip || '10.0.0.1', ...(token && { authorization: `Bearer ${token}` }), ...headers }, ...(body !== undefined || method !== 'GET' ? { body: JSON.stringify(body ?? {}) } : {}) });
    if (raw) return r; const j = await r.json(); assert.equal(r.status, status, `${method} ${path} -> ${r.status} ${JSON.stringify(j)}`); return j;
  };
  let n = 0;
  const as = (token, extra = {}) => ({ token, ...extra, get: (p, status) => call('GET', p, { token, status }), post: (p, body, status) => call('POST', p, { token, body, status }), put: (p, body, status) => call('PUT', p, { token, body, status }), del: (p, body, status) => call('DELETE', p, { token, body, status }) });
  Object.assign(kit, { mf, db, call, as, stop: () => mf.dispose(), sql: async (q, ...a) => (await db.prepare(q).bind(...a).all()).results,
    tick: async (ms = 0, clean = false) => { kit.now += ms; const r = await (await mf.dispatchFetch(`https://app.test/tick${clean ? '?clean' : ''}`, { headers: { 'x-now': String(kit.now) } })).json(); assert.deepEqual(r.errors, []); },
    user: async (name, lang = 'en') => { kit.ip = `10.0.${n >> 8}.${n & 255}`; const phone = `0300${String(1000000 + n++)}`, r = await call('POST', '/auth/register', { body: { name, phone, password: 'password1', adult: true, accept_privacy: true, lang } }); return as(r.token, { id: r.user.id, phone, recovery: r.recovery_code, name }); },
    join: async (owner, fid, who, role) => { const { code } = await owner.post(`/families/${fid}/invites`, { role }); await who.post('/join', { code }); await owner.post(`/families/${fid}/pending/${who.id}`, { approve: true }); return who; },
    child: async (g, fid, name = 'Ali') => { const login = `kid${n++}x`, { id } = await g.post(`/families/${fid}/children`, { name, login, password: 'password1', age_band: 'under13', guardian_consent: true }); const r = await call('POST', '/auth/login', { body: { login, password: 'password1' } }); return as(r.token, { id, login, name }); },
    family: async () => { const mom = await kit.user('Mom'), { id: fid } = await mom.post('/families', { name: 'Test Family' }), dad = await kit.join(mom, fid, await kit.user('Dad'), 'guardian'), sis = await kit.join(mom, fid, await kit.user('Sis'), 'adult'), kid = await kit.child(mom, fid); return { fid, mom, dad, sis, kid }; },
    at: (who, p, o = {}) => who.post('/location', { points: [{ lat: p.lat, lng: p.lng, acc: 15, ts: kit.now, ...o }] }),
    alerts: async (who) => (await who.get('/alerts')).alerts, see: async (who, fid, target) => (await who.get(`/families/${fid}/overview`)).members.find((m) => m.id === target.id) });
  return kit;
}
