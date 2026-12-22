// Location updates, device status, safe zones, SOS, check-ins, reminders and journeys.
import { id, str, num, int, one, bad, deny, missing, hhmm, daysOf, uuid, limit, audit, flag, setting, J, Fail, MIN, HOUR, DAY, metres, nextAt, clock } from './lib.js';
import { isGuard, membersOf, subject, manages, mayPropose, canSee, shareOn, viewersOf, defaultRecipients, onlyMembers, limitsOf } from './access.js';
import { notify, pushHost } from './notify.js';
import { smsSos, smsSafe, smsState } from './outbound.js';
import { openSession } from './family.js';

const famOf = async (c, fid) => c.db.one('SELECT * FROM families WHERE id=?', fid);

async function zoneCheck(c, fam, members, me, share, pts) {
  const rules = await c.db.all(`SELECT r.*, z.name, z.lat, z.lng, z.radius FROM zone_rules r JOIN zones z ON z.id=r.zone_id WHERE z.family_id=? AND z.archived_at IS NULL AND r.user_id=? AND r.accepted=1`, fam.id, me.user_id);
  for (const r of rules) for (const p of pts) {
    if (p.ts <= (r.last_ts || 0) || p.acc > 200) continue; // out of order, or too rough to judge
    const d = metres(p.lat, p.lng, r.lat, r.lng), slack = Math.max(p.acc, 30);
    const now = d <= r.radius ? 'inside' : d > r.radius + slack + 20 ? 'outside' : null; r.last_ts = p.ts; // null = near the edge: keep the old state
    if (!now || now === r.state) { await c.db.run('UPDATE zone_rules SET last_ts=? WHERE zone_id=? AND user_id=?', p.ts, r.zone_id, me.user_id); continue; }
    const first = r.state === 'unknown'; r.state = now;
    await c.db.run('UPDATE zone_rules SET state=?,state_at=?,last_ts=? WHERE zone_id=? AND user_id=?', now, p.ts, p.ts, r.zone_id, me.user_id);
    if (first || !(now === 'inside' ? r.arrive : r.depart) || !(await flag(c, 'zones'))) continue;
    const t = new Date(p.ts + fam.tz_offset * MIN), hm = t.toISOString().slice(11, 16);
    const inTime = r.from_time <= r.to_time ? hm >= r.from_time && hm <= r.to_time : hm >= r.from_time || hm <= r.to_time;
    if (r.days[t.getUTCDay()] !== '1' || !inTime) continue;
    const want = J(r.notify, []), who = viewersOf(members, me, share, c.now).filter((v) => want.includes(v));
    await notify(c, who, { family: fam, cat: now === 'inside' ? 'arrive' : 'depart', key: now === 'inside' ? 'zone_arrive' : 'zone_depart', params: { name: me.name, zone: r.name, time: p.ts }, ref: r.zone_id, dedupe: `zone:${r.zone_id}:${me.user_id}:${p.ts}` });
  }
}
/** What is this person currently allowed / asked to send their location for? */
async function grants(c, uid) {
  const [s, j, e] = await Promise.all([
    c.db.all("SELECT s.* FROM shares s JOIN members m ON m.family_id=s.family_id AND m.user_id=s.user_id AND m.status='active' JOIN families f ON f.id=s.family_id AND f.status='active' WHERE s.user_id=? AND s.state='active' AND (s.expires_at IS NULL OR s.expires_at>?)", uid, c.now),
    c.db.all("SELECT * FROM journeys WHERE user_id=? AND status='active'", uid), c.db.all("SELECT * FROM sos WHERE user_id=? AND status='active' AND created_at>?", uid, c.now - 12 * HOUR)]);
  return [...s.map((x) => ({ ctx: 'share', ctx_id: 'share', family_id: x.family_id, from: x.started_at, row: x })), ...j.map((x) => ({ ctx: 'journey', ctx_id: x.id, family_id: x.family_id, from: x.started_at })), ...e.map((x) => ({ ctx: 'sos', ctx_id: x.id, family_id: x.family_id, from: x.pressed_at - MIN }))];
}
const status = async (c, g) => ({ active: [...new Set(g.map((x) => x.ctx))], stop: !g.length, interval_s: g.some((x) => x.ctx !== 'share') ? 20 : await setting(c, 'location_interval_s') });
async function deviceUpdate(c, b) {
  const did = uuid(b.id, 'device'), old = await c.db.one('SELECT * FROM devices WHERE id=?', did); if (old?.status === 'disabled') deny('device_disabled');
  const same = old?.user_id === c.user.id ? old : {}, keep = (k, v) => (b[k] === undefined ? same[k] ?? null : v(b[k]));
  const f = [one(b.platform || same.platform || 'web', ['android', 'ios', 'web'], 'platform'), keep('model', (v) => str(v, 80, 'model', { optional: true })), keep('app_version', (v) => str(v, 20, 'version', { optional: true })), keep('push_token', (v) => str(v, 400, 'push_token', { optional: true })),
    keep('battery', (v) => (v === null ? null : int(v, 0, 100, 'battery'))), keep('loc_perm', (v) => one(v, ['always', 'in_use', 'denied', 'unknown'], 'loc_perm')), keep('loc_service', (v) => (v === null ? null : v ? 1 : 0)), keep('notif_perm', (v) => (v === null ? null : v ? 1 : 0)), keep('network', (v) => one(v, ['wifi', 'mobile', 'online', 'none', 'unknown'], 'network'))];
  if (b.push_token) await c.db.run('UPDATE devices SET push_token=NULL WHERE push_token=? AND id<>?', b.push_token, did);
  await c.db.run(`INSERT INTO devices (id,user_id,platform,model,app_version,push_token,battery,loc_perm,loc_service,notif_perm,network,last_seen,last_sync,created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?12,?12)
    ON CONFLICT(id) DO UPDATE SET user_id=?2,platform=?3,model=?4,app_version=?5,push_token=?6,battery=?7,loc_perm=?8,loc_service=?9,notif_perm=?10,network=?11,last_seen=?12,last_sync=?12`, did, c.user.id, ...f, c.now);
  if (b.web_push !== undefined) await c.db.run('UPDATE devices SET web_push=? WHERE id=?', b.web_push === null ? null : pushHost(b.web_push) || bad('web_push_invalid'), did);
  await c.db.run('UPDATE shares SET offline_alerted=0 WHERE user_id=? AND offline_alerted=1', c.user.id);
  const low = await setting(c, 'low_battery'), bat = f[4], isLow = bat !== null && bat <= low, off = f[5] === 'denied' || f[6] === 0, wasLow = !!same.low_alerted, wasOff = !!same.loc_alerted;
  if (isLow !== wasLow || off !== wasOff) {
    if ((isLow && !wasLow) || (off && !wasOff)) for (const s of (await grants(c, c.user.id)).filter((x) => x.ctx === 'share')) {
      const all = await membersOf(c, s.family_id), me = all.find((m) => m.user_id === c.user.id), fam = await famOf(c, s.family_id), who = viewersOf(all, me, s.row, c.now);
      if (isLow && !wasLow) await notify(c, who, { family: fam, cat: 'battery', key: 'low_battery', params: { name: me.name, battery: bat, time: c.now }, dedupe: `bat:${did}:${c.now}` });
      if (off && !wasOff) await notify(c, who, { family: fam, cat: 'location', key: 'loc_off', params: { name: me.name }, dedupe: `off:${did}:${c.now}` });
    }
    await c.db.run('UPDATE devices SET low_alerted=?,loc_alerted=? WHERE id=?', isLow || (wasLow && bat !== null && bat <= low + 5) ? 1 : 0, off ? 1 : 0, did);
  }
  return did;
}

// ---- SOS ----
/** People for each step. 1: primary contacts (and guardians of a child, caregivers of the person). 2: other contacts and guardians. 3: every adult member. */
export async function sosPeople(c, fid, uid, level) {
  const all = await membersOf(c, fid), me = all.find((m) => m.user_id === uid), others = all.filter((m) => m.user_id !== uid && m.kind === 'adult');
  const ks = await c.db.all('SELECT phone,level FROM contacts WHERE user_id=?', uid), has = (m, ...lv) => ks.some((k) => k.phone === m.phone && lv.includes(k.level));
  const care = (m) => m.role === 'caregiver' && m.care_for.includes(uid);
  const l1 = others.filter((m) => has(m, 'primary') || care(m) || (me?.kind === 'child' && isGuard(m))), l2 = others.filter((m) => has(m, 'primary', 'secondary', 'caregiver', 'family') || isGuard(m) || care(m)), l3 = others.filter((m) => m.role !== 'caregiver' || care(m));
  return (level === 1 ? (l1.length ? l1 : l2.length ? l2 : l3) : level === 2 ? l2 : l3).map((m) => m.user_id);
}
export async function alertSos(c, s, fam, name, level) {
  const have = new Set((await c.db.all('SELECT user_id FROM sos_recipients WHERE sos_id=?', s.id)).map((x) => x.user_id)), add = (await sosPeople(c, s.family_id, s.user_id, level)).filter((u) => !have.has(u));
  if (add.length) {
    await c.db.batch(add.map((u) => c.db.p('INSERT INTO sos_recipients (sos_id,user_id,level,queued_at) VALUES (?,?,?,?) ON CONFLICT DO NOTHING', s.id, u, level, c.now)));
    await notify(c, add, { family: fam, cat: 'sos', key: 'sos', params: { name, time: s.pressed_at }, ref: s.id, urgent: true, dedupe: `sos:${s.id}` });
  }
  return add.length;
}
const sosView = async (c, s) => {
  const rs = await c.db.all('SELECT r.*, u.name FROM sos_recipients r JOIN users u ON u.id=r.user_id WHERE r.sos_id=? ORDER BY r.level,u.name', s.id);
  return { id: s.id, user_id: s.user_id, status: s.status, message: s.message, pressed_at: s.pressed_at, created_at: s.created_at, closed_at: s.closed_at, close_note: s.close_note, location: s.lat === null ? null : { lat: s.lat, lng: s.lng, acc: s.acc, ts: s.loc_ts }, sms: await smsState(c, s.id),
    recipients: rs.map((q) => ({ user_id: q.user_id, name: q.name, level: q.level, status: q.ack_at ? 'acknowledged' : q.delivered_at ? 'delivered' : 'queued', at: q.ack_at || q.delivered_at || q.queued_at, note: q.ack_note })) };
};
async function sosFor(c) { // the person, or someone who received the alert
  const s = await c.db.one('SELECT s.*, u.name FROM sos s JOIN users u ON u.id=s.user_id WHERE s.id=? AND s.family_id=?', c.p.x, c.family.id) || missing();
  if (s.user_id !== c.user.id && !(await c.db.one('SELECT 1 x FROM sos_recipients WHERE sos_id=? AND user_id=?', s.id, c.user.id))) missing(); return s;
}

export default (r) => {
  // ---- device + location ----
  r('POST', '/device', 'device', async (c) => { const did = await deviceUpdate(c, c.body); return { id: did, ...(await status(c, await grants(c, c.user.id))) }; });
  r('POST', '/device/token', 'user', async (c) => { const d = uuid(c.body.id, 'device'); await c.db.run("DELETE FROM sessions WHERE subject_id=? AND scope='device' AND device_id=?", c.user.id, d); return { device_token: await openSession(c, 'user', c.user.id, 'device', c.session.token_hash, d) }; });
  r('GET', '/devices', 'user', async (c) => ({ devices: await c.db.all('SELECT id,platform,model,app_version,battery,last_seen FROM devices WHERE user_id=? ORDER BY last_seen DESC', c.user.id) }));
  r('POST', '/location', 'device', async (c) => {
    await limit(c, `loc:${c.user.id}`, 40, MIN); if (c.body.device) await deviceUpdate(c, c.body.device);
    const raw = Array.isArray(c.body.points) ? c.body.points.slice(-50) : bad('points_invalid'), g = await grants(c, c.user.id);
    const pts = raw.map((p) => ({ lat: num(p.lat, -90, 90, 'lat'), lng: num(p.lng, -180, 180, 'lng'), acc: num(p.acc ?? 100, 0, 100000, 'acc'), battery: p.battery == null ? null : int(p.battery, 0, 100, 'battery'), ts: int(p.ts, 0, 1e14, 'ts') + c.skew }))
      .filter((p) => p.ts <= c.now + 2 * MIN && p.ts > c.now - DAY).map((p) => ({ ...p, ts: Math.min(p.ts, c.now) })).sort((a, b) => a.ts - b.ts);
    const put = []; let stored = 0;
    for (const x of g) for (const p of pts) if (p.ts >= x.from) { stored++; put.push(c.db.p('INSERT INTO locations (family_id,user_id,ctx,ctx_id,lat,lng,acc,battery,ts,received_at) VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING', x.family_id, c.user.id, x.ctx, x.ctx_id, p.lat, p.lng, p.acc, p.battery, p.ts, c.now)); }
    const last = pts.at(-1); if (last) for (const x of g) if (x.ctx === 'sos') put.push(c.db.p('UPDATE sos SET lat=?,lng=?,acc=?,loc_ts=? WHERE id=? AND COALESCE(loc_ts,0)<?', last.lat, last.lng, last.acc, last.ts, x.ctx_id, last.ts));
    await c.db.batch(put); if (last) for (const x of g) if (x.ctx === 'sos') c.later(smsSos(c, await c.db.one('SELECT * FROM sos WHERE id=?', x.ctx_id)));
    for (const x of g) if (x.ctx === 'share') { const all = await membersOf(c, x.family_id), me = all.find((m) => m.user_id === c.user.id); if (me) await zoneCheck(c, await famOf(c, x.family_id), all, me, x.row, pts.filter((p) => p.ts >= x.from)); }
    return { stored, ...(await status(c, g)) };
  });

  // ---- safe zones ----
  const zoneFields = (b) => [str(b.name, 60, 'name'), one(b.kind, ['home', 'school', 'college', 'work', 'office', 'relative', 'other'], 'kind'), num(b.lat, -90, 90, 'lat'), num(b.lng, -180, 180, 'lng'), int(b.radius, 100, 5000, 'radius')];
  const zone = async (c) => (await c.db.one('SELECT * FROM zones WHERE id=? AND family_id=? AND archived_at IS NULL', c.p.x, c.family.id)) || missing();
  r('POST', '/families/:fid/zones', 'guard', async (c) => {
    if (!(await flag(c, 'zones'))) deny('feature_off'); const f = zoneFields(c.body), l = await limitsOf(c, c.family.id), i = id();
    if ((await c.db.one('SELECT COUNT(*) n FROM zones WHERE family_id=? AND archived_at IS NULL', c.family.id)).n >= l.zones) throw new Fail(402, 'plan_zones_full', { limit: l.zones });
    await c.db.run('INSERT INTO zones (id,family_id,name,kind,lat,lng,radius,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?)', i, c.family.id, ...f, c.user.id, c.now); await audit(c, 'zone.created', c.family.id, i); return { id: i };
  });
  r('PUT', '/families/:fid/zones/:x', 'guard', async (c) => { const z = await zone(c); await c.db.run('UPDATE zones SET name=?,kind=?,lat=?,lng=?,radius=? WHERE id=?', ...zoneFields({ ...z, ...c.body }), z.id); await c.db.run("UPDATE zone_rules SET state='unknown',state_at=NULL WHERE zone_id=?", z.id); return { ok: true }; });
  r('DELETE', '/families/:fid/zones/:x', 'guard', async (c) => { const z = await zone(c); await c.db.run('UPDATE zones SET archived_at=? WHERE id=?', c.now, z.id); await audit(c, 'zone.archived', c.family.id, z.id); return { ok: true }; });
  r('PUT', '/families/:fid/zones/:x/rules/:uid', 'guard', async (c) => {
    const z = await zone(c), m = await subject(c, c.p.uid), b = c.body, all = await membersOf(c, c.family.id), auto = manages(c, m), who = onlyMembers(all, b.notify ?? [c.user.id], m.user_id); if (!who.length) bad('notify_empty');
    await c.db.run(`INSERT INTO zone_rules (zone_id,user_id,arrive,depart,days,from_time,to_time,notify,accepted) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9) ON CONFLICT(zone_id,user_id) DO UPDATE SET arrive=?3,depart=?4,days=?5,from_time=?6,to_time=?7,accepted=CASE WHEN notify=?8 THEN MAX(accepted,?9) ELSE ?9 END,notify=?8`,
      z.id, m.user_id, b.arrive === false ? 0 : 1, b.depart === false ? 0 : 1, daysOf(b.days), hhmm(b.from ?? '00:00', 'from'), hhmm(b.to ?? '23:59', 'to'), JSON.stringify(who), auto ? 1 : 0);
    if (!auto) await notify(c, [m.user_id], { family: c.family, cat: 'member', key: 'zone_ask', params: { by: c.user.name, zone: z.name }, ref: z.id }); return { ok: true, needs_acceptance: !auto };
  });
  r('DELETE', '/families/:fid/zones/:x/rules/:uid', 'member', async (c) => { const z = await zone(c), m = await subject(c, c.p.uid); if (!isGuard(c.m) && !(m.user_id === c.user.id && m.kind === 'adult')) deny(); await c.db.run('DELETE FROM zone_rules WHERE zone_id=? AND user_id=?', z.id, m.user_id); return { ok: true }; });
  r('POST', '/families/:fid/zones/:x/accept', 'member', async (c) => { const z = await zone(c); if (c.user.kind !== 'adult') deny('guardian_managed'); await c.db.run('UPDATE zone_rules SET accepted=1 WHERE zone_id=? AND user_id=?', z.id, c.user.id); await audit(c, 'zone.accepted', c.family.id, z.id); return { ok: true }; });

  // ---- SOS: never limited by plan or feature flags ----
  r('POST', '/families/:fid/sos', 'member', async (c) => {
    const b = c.body, i = uuid(b.id, 'id'), prev = await c.db.one('SELECT * FROM sos WHERE id=?', i); if (prev && prev.user_id === c.user.id && prev.status === 'active' && b.lat != null) { const at = { lat: num(b.lat, -90, 90, 'lat'), lng: num(b.lng, -180, 180, 'lng') }; await c.db.run('UPDATE sos SET lat=?,lng=?,acc=?,loc_ts=? WHERE id=?', at.lat, at.lng, num(b.acc ?? 100, 0, 1e5, 'acc'), c.now, i); c.later(smsSos(c, { ...prev, ...at })); return { sos: await sosView(c, await c.db.one('SELECT * FROM sos WHERE id=?', i)), repeated: true }; }
    if (prev) return prev.user_id === c.user.id ? { sos: await sosView(c, prev), repeated: true } : bad('id_invalid');
    const lat = b.lat == null ? null : num(b.lat, -90, 90, 'lat'), lng = b.lat == null ? null : num(b.lng, -180, 180, 'lng'), acc = b.lat == null ? null : num(b.acc ?? 100, 0, 1e5, 'acc'), lts = b.lat == null ? null : Math.min(c.now, b.loc_ts == null ? c.now : int(b.loc_ts, 0, 1e14, 'loc_ts') + c.skew);
    const open = await c.db.one("SELECT * FROM sos WHERE user_id=? AND family_id=? AND status='active'", c.user.id, c.family.id);
    if (open) { if (lat !== null) await c.db.run('UPDATE sos SET lat=?,lng=?,acc=?,loc_ts=? WHERE id=?', lat, lng, acc, lts, open.id); if (lat !== null) c.later(smsSos(c, { ...open, lat, lng })); return { sos: await sosView(c, { ...open, ...(lat !== null && { lat, lng, acc, loc_ts: lts }) }), repeated: true }; }
    await limit(c, `sos:${c.user.id}`, 10, HOUR); // stops a flood of fake alerts; the app still offers a direct call and SMS
    const pressed = Math.min(c.now, Math.max((b.pressed_at == null ? c.now : int(b.pressed_at, 0, 1e14, 'pressed_at') + c.skew), c.now - DAY)), esc = await setting(c, 'sos_escalation_min');
    await c.db.run("INSERT INTO sos (id,family_id,user_id,message,status,lat,lng,acc,loc_ts,pressed_at,created_at,next_escalation_at) VALUES (?,?,?,?,'active',?,?,?,?,?,?,?)", i, c.family.id, c.user.id, str(b.message, 200, 'message', { optional: true }) || c.user.sos_message, lat, lng, acc, lts, pressed, c.now, c.now + esc * MIN);
    const s = await c.db.one('SELECT * FROM sos WHERE id=?', i); await alertSos(c, s, c.family, c.user.name, 1); c.later(smsSos(c, s)); await audit(c, 'sos.started', c.family.id, i); return { sos: await sosView(c, s) };
  });
  r('GET', '/families/:fid/sos', 'member', async (c) => ({ history: (await c.db.all(`SELECT s.id,s.user_id,u.name,s.status,s.pressed_at,s.closed_at,s.close_note,(SELECT COUNT(*) FROM sos_recipients r WHERE r.sos_id=s.id AND r.ack_at IS NOT NULL) acks FROM sos s JOIN users u ON u.id=s.user_id
    WHERE s.family_id=?1 AND (s.user_id=?2 OR EXISTS(SELECT 1 FROM sos_recipients r WHERE r.sos_id=s.id AND r.user_id=?2)) ORDER BY s.pressed_at DESC LIMIT 50`, c.family.id, c.user.id)) }));
  r('GET', '/families/:fid/sos/:x', 'member', async (c) => ({ sos: await sosView(c, await sosFor(c)) }));
  r('POST', '/families/:fid/sos/:x/ack', 'member', async (c) => {
    const s = await sosFor(c); if (s.user_id === c.user.id) deny(); const note = str(c.body.note, 120, 'note', { optional: true });
    const n = await c.db.run('UPDATE sos_recipients SET ack_at=?,delivered_at=COALESCE(delivered_at,?),ack_note=? WHERE sos_id=? AND user_id=? AND ack_at IS NULL', c.now, c.now, note, s.id, c.user.id);
    if (n) { await c.db.run('UPDATE sos SET next_escalation_at=NULL WHERE id=?', s.id); await notify(c, [s.user_id], { family: c.family, cat: 'sos', key: 'sos_ack', params: { name: c.user.name, note: note || '' }, ref: s.id, dedupe: `ack:${s.id}:${c.user.id}` }); await audit(c, 'sos.acknowledged', c.family.id, s.id); } return { ok: true };
  });
  r('POST', '/families/:fid/sos/:x/close', 'member', async (c) => {
    const s = await sosFor(c), self = s.user_id === c.user.id; if (c.body.confirm !== true) bad('confirm_required'); if (s.status !== 'active') return { ok: true, status: s.status };
    const to = self ? one(c.body.as ?? 'cancelled', ['cancelled', 'resolved'], 'as') : 'resolved', note = str(c.body.note, 120, 'note', { optional: true });
    await c.db.run("UPDATE sos SET status=?,closed_at=?,closed_by=?,close_note=?,next_escalation_at=NULL WHERE id=? AND status='active'", to, c.now, c.user.id, note, s.id);
    c.later(smsSafe(c, s)); const who = [s.user_id, ...(await c.db.all('SELECT user_id FROM sos_recipients WHERE sos_id=?', s.id)).map((x) => x.user_id)].filter((u) => u !== c.user.id);
    await notify(c, who, { family: c.family, cat: 'sos', key: to === 'cancelled' ? 'sos_cancelled' : 'sos_resolved', params: { name: s.name, by: c.user.name, note: note || '' }, ref: s.id, dedupe: `close:${s.id}` }); await audit(c, `sos.${to}`, c.family.id, s.id); return { ok: true, status: to };
  });

  // ---- check-ins ----
  r('POST', '/families/:fid/checkins', 'member', async (c) => {
    await limit(c, `chk:${c.user.id}`, 60, HOUR); const b = c.body, i = uuid(b.id, 'id'), kind = one(b.kind, ['home', 'school', 'work', 'returning', 'help', 'safe'], 'kind'), all = await membersOf(c, c.family.id);
    const made = Math.min(c.now, Math.max((b.made_at == null ? c.now : int(b.made_at, 0, 1e14, 'made_at') + c.skew), c.now - 7 * DAY)), base = defaultRecipients(all, c.user.id), to = Array.isArray(b.to) ? onlyMembers(all, c.user.kind === 'child' ? [...b.to, ...base] : b.to, c.user.id) : base, note = str(b.note, 140, 'note', { optional: true });
    if (!(await c.db.run('INSERT INTO checkins (id,family_id,user_id,kind,note,recipients,made_at,received_at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING', i, c.family.id, c.user.id, kind, note, JSON.stringify(to), made, c.now))) return { ok: true, repeated: true };
    await c.db.run("UPDATE dues SET status='done' WHERE family_id=? AND user_id=? AND status<>'done' AND due_at-1800000<=? AND deadline>=?", c.family.id, c.user.id, made, made);
    await notify(c, to, kind === 'help' ? { family: c.family, cat: 'sos', key: 'help', params: { name: c.user.name, time: made, note: note || '' }, ref: i, urgent: true, dedupe: `chk:${i}` } : { family: c.family, cat: 'checkin', key: 'checkin', params: { name: c.user.name, what: kind, time: made, note: note || '' }, ref: i, dedupe: `chk:${i}` });
    return { ok: true, told: to.length };
  });
  r('POST', '/families/:fid/schedules', 'member', async (c) => {
    const b = c.body, m = await subject(c, b.user_id || c.user.id); if (!mayPropose(c, m)) deny(); const type = one(b.type, ['checkin', 'medication', 'appointment', 'safety'], 'type'), auto = manages(c, m), l = await limitsOf(c, c.family.id);
    if ((await c.db.one('SELECT COUNT(*) n FROM schedules WHERE family_id=? AND enabled=1', c.family.id)).n >= l.schedules) throw new Fail(402, 'plan_schedules_full', { limit: l.schedules });
    const once = b.once_at == null ? null : int(b.once_at, c.now, c.now + 400 * DAY, 'once_at'); if (once && type === 'checkin') bad('time_required'); const time = once ? null : hhmm(b.time, 'time'), days = daysOf(b.days), i = id();
    await c.db.run('INSERT INTO schedules (id,family_id,user_id,type,title,time,days,once_at,grace_min,created_by,accepted,next_at,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)', i, c.family.id, m.user_id, type, str(b.title, 80, 'title', { optional: type === 'checkin' }) || '', time, days, once, int(b.grace_min ?? 30, 5, 720, 'grace_min'), c.user.id, auto ? 1 : 0, once || nextAt(time, days, c.family.tz_offset, c.now), c.now);
    if (!auto) await notify(c, [m.user_id], { family: c.family, cat: 'member', key: 'schedule_ask', params: { by: c.user.name, time: time || clock(once, c.family.tz_offset) }, ref: i }); return { id: i, needs_acceptance: !auto };
  });
  const sched = async (c) => (await c.db.one('SELECT * FROM schedules WHERE id=? AND family_id=? AND enabled=1', c.p.x, c.family.id)) || missing();
  r('POST', '/families/:fid/schedules/:x/accept', 'member', async (c) => { const s = await sched(c); if (s.user_id !== c.user.id || c.user.kind !== 'adult') deny(); await c.db.run('UPDATE schedules SET accepted=1,next_at=? WHERE id=?', s.once_at || nextAt(s.time, s.days, c.family.tz_offset, c.now), s.id); return { ok: true }; });
  r('DELETE', '/families/:fid/schedules/:x', 'member', async (c) => { const s = await sched(c), m = await subject(c, s.user_id); if (!manages(c, m) && s.created_by !== c.user.id) deny(); await c.db.run('UPDATE schedules SET enabled=0 WHERE id=?', s.id); await c.db.run("DELETE FROM dues WHERE schedule_id=? AND status='pending'", s.id); return { ok: true }; });
  r('GET', '/families/:fid/checkin-history', 'member', async (c) => {
    const m = await subject(c, c.q.get('user_id') || c.user.id), mine = m.user_id === c.user.id; const ks = await c.db.all('SELECT id,kind,note,made_at,recipients FROM checkins WHERE family_id=? AND user_id=? ORDER BY made_at DESC LIMIT 100', c.family.id, m.user_id);
    return { checkins: ks.filter((k) => mine || J(k.recipients, []).includes(c.user.id)).map(({ recipients, ...k }) => k), missed: mine || (isGuard(c.m) && m.kind === 'child') ? await c.db.all("SELECT due_at,deadline FROM dues WHERE family_id=? AND user_id=? AND status='missed' ORDER BY due_at DESC LIMIT 50", c.family.id, m.user_id) : [] };
  });

  // ---- journeys ----
  r('POST', '/families/:fid/journeys', 'member', async (c) => {
    if (!(await flag(c, 'journeys')) || !(await limitsOf(c, c.family.id)).journeys) deny('feature_off'); const b = c.body, i = uuid(b.id, 'id'); if (b.consent !== true) bad('consent_required');
    if (await c.db.one('SELECT 1 x FROM journeys WHERE id=? AND user_id=?', i, c.user.id)) return { id: i, repeated: true };
    if (await c.db.one("SELECT 1 x FROM journeys WHERE user_id=? AND status='active'", c.user.id)) throw new Fail(409, 'journey_active');
    const all = await membersOf(c, c.family.id), g = c.user.kind === 'child' ? all.filter(isGuard).map((m) => m.user_id) : [], who = onlyMembers(all, [...(Array.isArray(b.contacts) ? b.contacts : []), ...g], c.user.id); if (!who.length) bad('contacts_required');
    const eta = c.now + int(b.minutes, 5, 1440, 'minutes') * MIN, dest = str(b.dest_label, 80, 'destination');
    await c.db.run("INSERT INTO journeys (id,family_id,user_id,contacts,from_label,dest_label,dest_lat,dest_lng,started_at,eta_at,status) VALUES (?,?,?,?,?,?,?,?,?,?,'active')", i, c.family.id, c.user.id, JSON.stringify(who), str(b.from_label, 80, 'from', { optional: true }), dest, b.dest_lat == null ? null : num(b.dest_lat, -90, 90, 'lat'), b.dest_lat == null ? null : num(b.dest_lng, -180, 180, 'lng'), c.now, eta);
    await notify(c, who, { family: c.family, cat: 'journey', key: 'journey_start', params: { name: c.user.name, dest, time: eta }, ref: i, dedupe: `js:${i}` }); return { id: i, eta_at: eta };
  });
  const trip = async (c) => (await c.db.one("SELECT * FROM journeys WHERE id=? AND family_id=? AND user_id=?", c.p.x, c.family.id, c.user.id)) || missing();
  r('POST', '/families/:fid/journeys/:x/end', 'member', async (c) => {
    const j = await trip(c), to = one(c.body.result, ['arrived', 'cancelled'], 'result'); if (j.status !== 'active') return { ok: true, status: j.status }; await c.db.run('UPDATE journeys SET status=?,ended_at=? WHERE id=?', to, c.now, j.id);
    await notify(c, J(j.contacts, []), { family: c.family, cat: 'journey', key: `journey_${to}`, params: { name: c.user.name, dest: j.dest_label, time: c.now }, ref: j.id, dedupe: `je:${j.id}` }); return { ok: true, status: to };
  });
  r('POST', '/families/:fid/journeys/:x/extend', 'member', async (c) => { const j = await trip(c); if (j.status !== 'active') bad('journey_ended'); const eta = Math.max(j.eta_at, c.now) + int(c.body.minutes, 5, 720, 'minutes') * MIN; await c.db.run('UPDATE journeys SET eta_at=?,reminded=0,overdue_at=NULL WHERE id=?', eta, j.id); return { eta_at: eta }; });
  r('GET', '/families/:fid/journeys', 'member', async (c) => ({ journeys: (await c.db.all('SELECT j.*,u.name FROM journeys j JOIN users u ON u.id=j.user_id WHERE j.family_id=? ORDER BY j.started_at DESC LIMIT 100', c.family.id)).filter((j) => j.user_id === c.user.id || J(j.contacts, []).includes(c.user.id)).map((j) => ({ id: j.id, name: j.name, dest_label: j.dest_label, started_at: j.started_at, eta_at: j.eta_at, ended_at: j.ended_at, status: j.status, overdue: !!j.overdue_at })) }));
};
