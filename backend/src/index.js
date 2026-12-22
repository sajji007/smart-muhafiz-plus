// Smart Muhafiz Plus API (Cloudflare Worker). A product of Zahi Tech.
import { database, Fail, sha, J, MIN, DAY } from './lib.js';
import { memberOf, isGuard } from './access.js';
import family from './family.js';
import safety from './safety.js';
import admin from './admin.js';
import { minute } from './jobs.js';

const routes = [];
const add = (method, path, auth, fn) => routes.push({ method, auth, fn, path, re: new RegExp(`^${path.replace(/:(\w+)/g, '(?<$1>[^/]+)')}$`) });
family(add); safety(add); admin(add);
export { routes };

const COOKIE = { user: '__Host-sm', staff: '__Host-smadm' };
const readCookie = (req, name) => (req.headers.get('cookie') || '').split(/;\s*/).find((x) => x.startsWith(`${name}=`))?.slice(name.length + 1);
async function context(req, env, ctx, now = Date.now()) {
  return { env, db: database(env.DB), now, req, ip: req?.headers.get('cf-connecting-ip') || 'local', later: (p) => (ctx?.waitUntil ? ctx.waitUntil(p.catch((e) => console.error(JSON.stringify({ push: String(e?.message || e) })))) : p) };
}
async function authenticate(c, need) {
  const staff = need.startsWith('staff'), kind = staff ? 'staff' : 'user', bearer = (c.req.headers.get('authorization') || '').replace(/^Bearer /, ''), t = bearer || readCookie(c.req, COOKIE[kind]);
  if (!t) throw new Fail(401, 'sign_in');
  const s = await c.db.one('SELECT * FROM sessions WHERE token_hash=? AND kind=? AND expires_at>?', await sha(t), kind, c.now); if (!s) throw new Fail(401, 'sign_in');
  if (s.scope === 'device' && need !== 'device') throw new Fail(403, 'forbidden');
  const who = await c.db.one(`SELECT * FROM ${staff ? 'staff' : 'users'} WHERE id=? AND status='active'`, s.subject_id); if (!who) throw new Fail(401, 'sign_in');
  c.session = s; c[kind] = who; if (c.now - s.last_used > DAY / 4) await c.db.run('UPDATE sessions SET last_used=? WHERE token_hash=?', c.now, s.token_hash);
  if (staff && need !== 'staff' && !who.is_super && !J(who.perms, []).includes(need.slice(6))) throw new Fail(403, 'forbidden');
}
const nativeOrigins = new Set(['https://localhost', 'capacitor://localhost']);
function reply(c, status, body) {
  const h = new Headers({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' }), origin = c.req.headers.get('origin');
  if (nativeOrigins.has(origin)) { h.set('access-control-allow-origin', origin); h.set('vary', 'origin'); }
  if (body?.session || body?.clear) { // websites get an HttpOnly cookie; only the phone app receives the token itself
    const { session, clear, staff, ...rest } = body; body = rest;
    if (session && nativeOrigins.has(origin)) body.token = session; else h.set('set-cookie', `${COOKIE[staff ? 'staff' : 'user']}=${session || ''}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${session ? (staff ? 43200 : 7776000) : 0}`);
  }
  if (status === 429 && body?.retry_s) h.set('retry-after', String(body.retry_s));
  return new Response(JSON.stringify(body), { status, headers: h });
}
export async function handle(req, env, ctx, now) {
  const c = await context(req, env, ctx, now), url = new URL(req.url), origin = req.headers.get('origin');
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: nativeOrigins.has(origin) ? { 'access-control-allow-origin': origin, 'access-control-allow-methods': 'GET,POST,PUT,DELETE', 'access-control-allow-headers': 'authorization,content-type,x-sm', 'access-control-max-age': '86400', vary: 'origin' } : {} });
  try {
    const path = url.pathname.replace(/^\/api/, ''); let m; const r = routes.find((x) => x.method === req.method && (m = x.re.exec(path))); if (!r) throw new Fail(404, 'not_found');
    c.p = m.groups || {}; c.q = url.searchParams; c.body = {};
    if (req.method !== 'GET') {
      if (req.headers.get('x-sm') !== '1' || (origin && origin !== url.origin && !nativeOrigins.has(origin))) throw new Fail(403, 'forbidden'); // blocks forged requests from other sites
      const t = await req.text(); if (t.length > 200000) throw new Fail(413, 'too_large'); c.body = t ? J(t, null) : {}; if (!c.body || typeof c.body !== 'object' || Array.isArray(c.body)) throw new Fail(400, 'json_invalid');
      c.skew = Number.isFinite(c.body.now) && Math.abs(c.now - c.body.now) > 3000 ? c.now - c.body.now : 0; // phones with a wrong clock: shift their times to server time
    }
    if (r.auth !== 'public') await authenticate(c, ['member', 'guard', 'owner'].includes(r.auth) ? 'user' : r.auth);
    if (c.p.fid) { // every family route passes here: strangers get the same answer as for a family that does not exist
      c.m = await memberOf(c, c.p.fid, c.user.id); c.family = c.m && (await c.db.one("SELECT * FROM families WHERE id=? AND status='active'", c.p.fid)); if (!c.family) throw new Fail(404, 'not_found');
      if ((r.auth === 'guard' && !isGuard(c.m)) || (r.auth === 'owner' && c.m.role !== 'owner')) throw new Fail(403, 'forbidden');
    }
    return reply(c, 200, await r.fn(c));
  } catch (e) {
    if (e instanceof Fail) return reply(c, e.status, { error: e.code, ...e.extra });
    console.error(JSON.stringify({ path: url.pathname, error: String(e?.message || e) })); return reply(c, 500, { error: 'server_error' });
  }
}
export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url); if (url.pathname === '/api/health') return Response.json({ ok: true }); if (url.pathname.startsWith('/api/')) return handle(req, env, ctx);
    return env.ASSETS ? env.ASSETS.fetch(req) : new Response('Not found', { status: 404 });
  },
  async scheduled(ev, env, ctx) { const c = await context(null, env, ctx, ev.scheduledTime || Date.now()); await minute(c); },
};
