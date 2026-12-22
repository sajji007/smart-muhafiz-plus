// In-app notifications + optional Firebase push. "Delivered" is written only when the person's own device confirms it.
import { id, J, b64, unb64, clock, MIN, setting } from './lib.js';
import { emailUrgent, usable } from './outbound.js';

export const CATS = ['sos', 'arrive', 'depart', 'missed', 'checkin', 'journey', 'battery', 'offline', 'location', 'invite', 'member', 'reminder', 'support'];
const FORCED = new Set(['sos', 'support', 'member']); // cannot be switched off
export const WHAT = {
  en: { home: 'Reached home safely', school: 'Reached school', work: 'Arrived at work', returning: 'Returning home', help: 'Need assistance', safe: 'Safe and okay' },
  ur: { home: 'خیریت سے گھر پہنچ گئے', school: 'اسکول پہنچ گئے', work: 'کام پر پہنچ گئے', returning: 'گھر واپس آ رہے ہیں', help: 'مدد چاہیے', safe: 'محفوظ اور ٹھیک' },
};
/** n = {cat,key,params,ref,urgent,dedupe,family}. People who switched the category off are skipped (never for SOS). */
export async function notify(c, userIds, n) {
  const ids = [...new Set(userIds)].filter(Boolean); if (!ids.length) return [];
  const rows = await c.db.all(`SELECT u.id, m.prefs FROM users u LEFT JOIN members m ON m.user_id=u.id AND m.family_id=?1
    WHERE u.status='active' AND u.id IN (SELECT value FROM json_each(?2))`, n.family?.id || '', JSON.stringify(ids));
  const made = [];
  for (const u of rows) {
    if (!FORCED.has(n.cat) && J(u.prefs || '{}', {})[n.cat] === false) continue;
    const nid = id();
    const ok = await c.db.run(`INSERT INTO notifications (id,user_id,family_id,cat,tkey,params,ref,urgent,dedupe,created_at,push_status)
      VALUES (?,?,?,?,?,?,?,?,?,?,'queued') ON CONFLICT(user_id,dedupe) DO NOTHING`,
      nid, u.id, n.family?.id || null, n.cat, n.key, JSON.stringify(n.params || {}), n.ref || null, n.urgent ? 1 : 0, n.dedupe || nid, c.now);
    if (ok) made.push(nid);
  }
  if (made.length) c.later(push(c, made));
  return made;
}
export async function templates(c) {
  c.tpl ??= Object.fromEntries((await c.db.all('SELECT * FROM templates')).map((t) => [`${t.key}|${t.lang}`, t]));
  return c.tpl;
}
export function render(tpl, n, lang, tz = 300) {
  const t = tpl[`${n.tkey}|${lang}`] || tpl[`${n.tkey}|en`] || { title: n.tkey, body: '' }, p = J(n.params, {});
  const val = (k) => (k === 'time' && typeof p.time === 'number' ? clock(p.time, tz) : k === 'what' ? WHAT[lang][p.what] || '' : p[k] ?? '');
  const fill = (s) => s.replace(/\{(\w+)\}/g, (_, k) => val(k)).trim();
  return { id: n.id, cat: n.cat, key: n.tkey, ref: n.ref, family_id: n.family_id, urgent: !!n.urgent, title: fill(t.title), body: fill(t.body),
    ts: n.created_at, read: !!n.read_at };
}

let cached; // access token, reused inside one Worker instance
async function accessToken(c) {
  const sa = J(c.env.FCM_SERVICE_ACCOUNT || '', null); if (!sa?.private_key) return null;
  if (cached && cached.exp > c.now + MIN && cached.key === sa.client_email) return { token: cached.token, project: sa.project_id };
  const enc = (o) => b64(new TextEncoder().encode(JSON.stringify(o))), iat = Math.floor(c.now / 1000);
  const head = `${enc({ alg: 'RS256', typ: 'JWT' })}.${enc({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: 'https://oauth2.googleapis.com/token', iat, exp: iat + 3600 })}`;
  const key = await crypto.subtle.importKey('pkcs8', unb64(sa.private_key.replace(/-----[^-]+-----|\s/g, '')), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = b64(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(head)));
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${head}.${sig}` });
  if (!r.ok) return null;
  const j = await r.json(); cached = { token: j.access_token, exp: c.now + j.expires_in * 1000, key: sa.client_email };
  return { token: j.access_token, project: sa.project_id };
}
// ---- browser push (free, no Firebase account): an empty wake-up call; the browser then fetches its alerts itself, so no text passes through the push company ----
export const vapid = (env) => { const k = J(env.VAPID_PRIVATE_JWK || '', null); return k?.d ? { jwk: k, pub: b64(new Uint8Array([4, ...unb64(k.x), ...unb64(k.y)])) } : null; };
export const pushHost = (u) => { try { const x = new URL(u); return x.protocol === 'https:' && !x.port && /^(fcm\.googleapis\.com|web\.push\.apple\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|[a-z0-9.-]+\.notify\.windows\.com)$/.test(x.hostname) ? x.href : null; } catch { return null; } };
async function wake(c, v, endpoint, urgent) {
  const enc = (o) => b64(new TextEncoder().encode(JSON.stringify(o))), head = `${enc({ alg: 'ES256', typ: 'JWT' })}.${enc({ aud: new URL(endpoint).origin, exp: Math.floor(c.now / 1000) + 43200, sub: c.env.VAPID_SUBJECT || 'mailto:sajji007@gmail.com' })}`;
  const key = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', d: v.jwk.d, x: v.jwk.x, y: v.jwk.y }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']), sig = b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(head)));
  return fetch(endpoint, { method: 'POST', headers: { authorization: `vapid t=${head}.${sig}, k=${v.pub}`, ttl: urgent ? '3600' : '86400', urgency: urgent ? 'high' : 'normal', 'content-length': '0' } });
}
/** Sends to Firebase and browsers. push_status: sent = Firebase accepted it (NOT proof the phone showed it), no_push = no key or no device. */
export async function push(c, nids) {
  const rows = await c.db.all(`SELECT n.*, u.lang, u.email, COALESCE(f.tz_offset,300) tz FROM notifications n JOIN users u ON u.id=n.user_id LEFT JOIN families f ON f.id=n.family_id
    WHERE n.id IN (SELECT value FROM json_each(?)) AND n.delivered_at IS NULL`, JSON.stringify(nids));
  if (!rows.length) return;
  let auth = null; try { auth = await accessToken(c); } catch { /* treated as not configured */ }
  const tpl = await templates(c), v = vapid(c.env);
  for (const n of rows) {
    await emailUrgent(c, n, render(tpl, n, n.lang, n.tz), n.email);
    const webs = v ? await c.db.all("SELECT id,web_push FROM devices WHERE user_id=? AND web_push IS NOT NULL AND status='active'", n.user_id) : [];
    const devs = auth ? await c.db.all("SELECT id,push_token FROM devices WHERE user_id=? AND push_token IS NOT NULL AND status='active'", n.user_id) : [];
    let sent = 0;
    for (const d of webs) try { const r = await wake(c, v, d.web_push, n.urgent); if (r.ok) sent++; else if (r.status === 404 || r.status === 410) await c.db.run('UPDATE devices SET web_push=NULL WHERE id=?', d.id); } catch { /* retried by the minute job */ }
    for (const d of devs) {
      const m = render(tpl, n, n.lang, n.tz);
      try {
        const r = await fetch(`https://fcm.googleapis.com/v1/projects/${auth.project}/messages:send`, { method: 'POST',
          headers: { authorization: `Bearer ${auth.token}`, 'content-type': 'application/json' },
          body: JSON.stringify({ message: { token: d.push_token, data: { id: n.id, cat: n.cat, title: m.title, body: m.body, urgent: n.urgent ? '1' : '0', ref: n.ref || '' },
            android: { priority: 'HIGH', ttl: n.urgent ? '3600s' : '86400s' } } }) });
        if (r.ok) sent++;
        else if (r.status === 404 || (r.status === 400 && (await r.text()).includes('registration token'))) await c.db.run('UPDATE devices SET push_token=NULL WHERE id=?', d.id);
      } catch { /* retried by the minute job */ }
    }
    await c.db.run('UPDATE notifications SET push_status=?, push_tries=push_tries+1 WHERE id=?', sent ? 'sent' : devs.length + webs.length ? 'failed' : 'no_push', n.id);
  }
}
/** A device or open app says it has these alerts. Also marks the SOS recipient row as delivered. */
export async function delivered(c, userId, nids, read) {
  const l = JSON.stringify(nids);
  await c.db.batch([
    c.db.p('UPDATE notifications SET delivered_at=COALESCE(delivered_at,?1), read_at=CASE WHEN ?2 THEN COALESCE(read_at,?1) ELSE read_at END WHERE user_id=?3 AND id IN (SELECT value FROM json_each(?4))', c.now, read ? 1 : 0, userId, l),
    c.db.p(`UPDATE sos_recipients SET delivered_at=COALESCE(delivered_at,?1) WHERE user_id=?2 AND sos_id IN
      (SELECT ref FROM notifications WHERE user_id=?2 AND tkey='sos' AND id IN (SELECT value FROM json_each(?3)))`, c.now, userId, l)]);
}
export const channels = async (c) => ({ push: !!J(c.env.FCM_SERVICE_ACCOUNT || '', null)?.private_key && !!(await setting(c, 'firebase')), web: !!vapid(c.env), sms: await usable(c, 'sms'), email: await usable(c, 'email') });
