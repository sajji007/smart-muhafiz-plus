// Optional paid channels. Both stay silent unless the server has the keys AND the Super Admin switched them on.
//   SMS:   SMS_GATEWAY_URL (https), SMS_GATEWAY_TOKEN. Receives POST {"to":"+92...","text":"..."}; any 2xx answer counts as accepted.
//   Email: EMAIL_API_URL (default Resend), EMAIL_API_KEY, EMAIL_FROM. Receives POST {"from","to":[..],"subject","text"}.
import { id, DAY, HOUR, setting, flag } from './lib.js';

const ready = { sms: (c) => /^https:\/\//.test(c.env.SMS_GATEWAY_URL || ''), email: (c) => !!(c.env.EMAIL_API_KEY && c.env.EMAIL_FROM) };
export const usable = async (c, ch) => ready[ch](c) && (await flag(c, ch)) && c.flags[ch] === true;
/** Records first, then sends: the same message can never go to the same target twice. */
async function send(c, ch, m) {
  const n = (await c.db.one('SELECT COUNT(*) n FROM outbound WHERE channel=? AND created_at>?', ch, c.now - DAY)).n; if (n >= (await setting(c, `${ch}_daily_limit`))) return;
  const oid = id(); if (!(await c.db.run("INSERT INTO outbound (id,channel,user_id,ref,purpose,target,name,status,created_at) VALUES (?,?,?,?,?,?,?,'sending',?) ON CONFLICT DO NOTHING", oid, ch, m.user_id || null, m.ref, m.purpose, m.to, m.name || null, c.now))) return;
  let ok = false; try {
    const [url, key, body] = ch === 'sms' ? [c.env.SMS_GATEWAY_URL, c.env.SMS_GATEWAY_TOKEN, { to: m.to, text: m.text }] : [c.env.EMAIL_API_URL || 'https://api.resend.com/emails', c.env.EMAIL_API_KEY, { from: c.env.EMAIL_FROM, to: [m.to], subject: m.subject, text: m.text }];
    ok = (await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...(key && { authorization: `Bearer ${key}` }) }, body: JSON.stringify(body) })).ok;
  } catch { /* recorded as failed below */ }
  await c.db.run('UPDATE outbound SET status=? WHERE id=?', ok ? 'accepted' : 'failed', oid);
}
/** SOS by SMS to contacts who are NOT in the family in this app. Waits for a location; the minute job sends without one after about a minute. */
export async function smsSos(c, s, force) {
  if ((s.lat === null && !force) || s.status !== 'active' || !(await usable(c, 'sms'))) return;
  const u = await c.db.one('SELECT name,lang FROM users WHERE id=?', s.user_id), to = await c.db.all(`SELECT k.name,k.phone FROM contacts k WHERE k.user_id=?1 AND k.level IN ('primary','secondary','caregiver')
    AND NOT EXISTS (SELECT 1 FROM users x JOIN members m ON m.user_id=x.id AND m.status='active' WHERE x.phone=k.phone AND m.family_id=?2) LIMIT 5`, s.user_id, s.family_id);
  const link = s.lat === null ? '' : ` https://maps.google.com/?q=${s.lat.toFixed(5)},${s.lng.toFixed(5)}`, text = (u.lang === 'ur' ? `ایمرجنسی: ${u.name} کو مدد چاہیے۔ ${s.message || ''}` : `EMERGENCY: ${u.name} needs help. ${s.message || ''}`).trim() + link + ' - Smart Muhafiz Plus';
  for (const k of to) await send(c, 'sms', { user_id: s.user_id, ref: s.id, purpose: 'sos', to: k.phone, name: k.name, text });
}
export async function smsSafe(c, s) { // the same people hear that it is over
  const rows = await c.db.all("SELECT target,name FROM outbound WHERE channel='sms' AND ref=? AND purpose='sos' AND status='accepted'", s.id); if (!rows.length || !(await usable(c, 'sms'))) return;
  const u = await c.db.one('SELECT name,lang FROM users WHERE id=?', s.user_id); for (const r of rows) await send(c, 'sms', { user_id: s.user_id, ref: s.id, purpose: 'closed', to: r.target, name: r.name, text: u.lang === 'ur' ? `${u.name}: ایمرجنسی الرٹ ختم ہو گیا ہے۔ - Smart Muhafiz Plus` : `${u.name}: the emergency alert is over. - Smart Muhafiz Plus` });
}
export async function emailUrgent(c, n, m, address) { if (n.urgent && address && (await usable(c, 'email'))) await send(c, 'email', { user_id: n.user_id, ref: n.id, purpose: 'alert', to: address, subject: m.title, text: `${m.body}\n\nSmart Muhafiz Plus` }); }
export const smsState = (c, sid) => c.db.all("SELECT name,status FROM outbound WHERE channel='sms' AND ref=? AND purpose='sos' ORDER BY created_at", sid);
export const purge = (c) => c.db.p('DELETE FROM outbound WHERE created_at<?', c.now - 90 * DAY);
