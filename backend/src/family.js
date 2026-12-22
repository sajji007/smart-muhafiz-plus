// Accounts, families, members, invitations, sharing consent and the family dashboard.
import { id, token, sha, code, hashPassword, checkPassword, str, num, int, one, bad, deny, missing, image, phone, loginName, password, limit, audit, flag, setting, J, Fail, DAY, MIN, HOUR, uuid } from './lib.js';
import { isGuard, membersOf, memberOf, subject, manages, canSee, shareOn, listed, limitsOf, onlyMembers, wardOrSelf } from './access.js';
import { smsState } from './outbound.js';
import { notify, templates, render, delivered, CATS, channels, vapid } from './notify.js';

const CONSENT = '2026-12';
const me = (u) => ({ id: u.id, name: u.name, login: u.login, phone: u.phone, kind: u.kind, age_band: u.age_band, avatar: u.avatar, lang: u.lang, large_text: !!u.large_text, email: u.email, sos_message: u.sos_message });
export async function openSession(c, kind, subj, scope = 'full', parent = null, device = null) {
  const t = token(), days = kind === 'staff' ? 0.5 : scope === 'device' ? 180 : 90;
  await c.db.run('INSERT INTO sessions (token_hash,kind,subject_id,scope,parent_hash,device_id,created_at,last_used,expires_at) VALUES (?,?,?,?,?,?,?,?,?)',
    await sha(t), kind, subj, scope, parent, device, c.now, c.now, c.now + days * DAY);
  return t;
}
const signedIn = async (c, u, extra = {}) => ({ user: me(u), ...extra, session: await openSession(c, 'user', u.id) });
const recovery = async (c, uid) => { const r = code(16); await c.db.run('UPDATE users SET recovery_hash=? WHERE id=?', await sha(`${c.env.PEPPER}|${r}`), uid); return r.match(/.{4}/g).join('-'); };
async function closeMembership(c, fid, uid, by) {
  await c.db.batch([
    c.db.p("UPDATE members SET status='removed' WHERE family_id=? AND user_id=?", fid, uid),
    c.db.p('DELETE FROM shares WHERE family_id=? AND user_id=?', fid, uid),
    c.db.p('DELETE FROM locations WHERE family_id=? AND user_id=?', fid, uid),
    c.db.p('DELETE FROM zone_rules WHERE user_id=? AND zone_id IN (SELECT id FROM zones WHERE family_id=?)', uid, fid),
    c.db.p('DELETE FROM dues WHERE user_id=? AND family_id=?', uid, fid),
    c.db.p('DELETE FROM schedules WHERE user_id=? AND family_id=?', uid, fid),
    c.db.p("UPDATE journeys SET status='cancelled', ended_at=? WHERE user_id=? AND family_id=? AND status='active'", c.now, uid, fid),
    c.db.p('DELETE FROM notifications WHERE user_id=? AND family_id=?', uid, fid)]);
  await audit(c, 'member.removed', fid, { uid, by });
}
export async function eraseUser(c, uid) {
  for (const m of await c.db.all("SELECT family_id FROM members WHERE user_id=? AND status<>'removed'", uid)) await closeMembership(c, m.family_id, uid, 'account deletion');
  const gone = (t) => c.db.p(`DELETE FROM ${t} WHERE user_id=?`, uid);
  await c.db.batch([gone('locations'), gone('shares'), gone('contacts'), gone('notifications'), gone('devices'), gone('checkins'), gone('zone_rules'), gone('dues'), gone('schedules'), gone('journeys'), gone('outbound'),
    c.db.p('DELETE FROM contacts WHERE linked_user_id=?', uid),
    c.db.p("DELETE FROM sessions WHERE kind='user' AND subject_id=?", uid),
    c.db.p('DELETE FROM ticket_msgs WHERE ticket_id IN (SELECT id FROM tickets WHERE user_id=?)', uid), gone('tickets'),
    c.db.p("UPDATE sos SET lat=NULL,lng=NULL,acc=NULL,loc_ts=NULL,message=NULL,close_note=NULL,status=CASE status WHEN 'active' THEN 'cancelled' ELSE status END,next_escalation_at=NULL WHERE user_id=?", uid),
    c.db.p("UPDATE users SET login='deleted:'||id, phone=NULL, name='Deleted account', avatar=NULL, email=NULL, sos_message=NULL, pass_hash='', recovery_hash=NULL, status='deleted', deleted_at=? WHERE id=?", c.now, uid)]);
  await audit(c, 'account.deleted', null, uid);
}
async function roomFor(c, fid) {
  const n = (await c.db.one("SELECT COUNT(*) n FROM members WHERE family_id=? AND status='active'", fid)).n, l = await limitsOf(c, fid);
  if (n >= l.members) throw new Fail(402, 'plan_members_full', { limit: l.members });
}

export default (r) => {
  r('GET', '/config', 'public', async (c) => ({
    now: c.now, notice: await setting(c, 'notice'), maintenance: await flag(c, 'maintenance') && !!c.flags.maintenance, flags: c.flags, map_tiles: await setting(c, 'map_tiles'),
    support_phone: await setting(c, 'support_phone'), firebase: await setting(c, 'firebase'), channels: await channels(c), vapid: vapid(c.env)?.pub || null, interval_s: await setting(c, 'location_interval_s'),
    app: await c.db.one("SELECT version,code,min_code,url,notes FROM app_versions WHERE platform='android' AND status='active' ORDER BY code DESC LIMIT 1") }));

  // ---- accounts ----
  r('POST', '/auth/register', 'public', async (c) => {
    await limit(c, `reg:${c.ip}`, 30, HOUR);
    if (!(await flag(c, 'registration'))) deny('registration_closed');
    if (c.body.adult !== true) bad('adult_confirmation_required'); // children get their account from a guardian
    if (c.body.accept_privacy !== true) bad('privacy_required');
    const p = phone(c.body.phone), name = str(c.body.name, 60, 'name'), hash = await hashPassword(c.env, password(c.body.password)), uid = id();
    const ok = await c.db.run("INSERT INTO users (id,login,phone,name,pass_hash,lang,created_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(login) DO NOTHING", uid, p, p, name, hash, c.body.lang === 'en' ? 'en' : 'ur', c.now);
    if (!ok) throw new Fail(409, 'phone_in_use');
    c.user = await c.db.one('SELECT * FROM users WHERE id=?', uid); await audit(c, 'account.created');
    return signedIn(c, c.user, { recovery_code: await recovery(c, uid) });
  });
  r('POST', '/auth/login', 'public', async (c) => {
    const l = loginName(c.body.login);
    await limit(c, `login-ip:${c.ip}`, 150, 15 * MIN); await limit(c, `login:${l}`, 10, 15 * MIN);
    const u = await c.db.one('SELECT * FROM users WHERE login=?', l), ok = await checkPassword(c.env, String(c.body.password || ''), u?.pass_hash);
    if (!u || !ok) throw new Fail(401, 'wrong_login');
    if (u.status !== 'active') deny('account_disabled');
    await c.db.run('DELETE FROM rate WHERE key=?', `login:${l}`); if (!u.pass_hash.startsWith(`${Number(c.env.PASSWORD_HASH_ITERATIONS) || 100000}$`)) await c.db.run('UPDATE users SET pass_hash=? WHERE id=?', await hashPassword(c.env, c.body.password), u.id); // follows a changed strength setting c.user = u; await audit(c, 'login');
    return signedIn(c, u);
  });
  r('POST', '/auth/recover', 'public', async (c) => {
    const l = loginName(c.body.login); await limit(c, `rec-ip:${c.ip}`, 10, HOUR); await limit(c, `rec:${l}`, 5, HOUR);
    const u = await c.db.one("SELECT * FROM users WHERE login=? AND status='active'", l);
    const given = await sha(`${c.env.PEPPER}|${String(c.body.recovery_code || '').toUpperCase().replace(/[^A-Z0-9]/g, '')}`);
    if (!u?.recovery_hash || u.recovery_hash !== given) throw new Fail(401, 'wrong_recovery');
    await c.db.run('UPDATE users SET pass_hash=? WHERE id=?', await hashPassword(c.env, password(c.body.password)), u.id);
    await c.db.run("DELETE FROM sessions WHERE kind='user' AND subject_id=?", u.id); c.user = u; await audit(c, 'account.recovered');
    return signedIn(c, u, { recovery_code: await recovery(c, u.id) });
  });
  r('POST', '/auth/logout', 'user', async (c) => {
    if (c.session.device_id || c.body.device_id) await c.db.run('DELETE FROM devices WHERE id=? AND user_id=?', c.session.device_id || String(c.body.device_id), c.user.id); // no more alerts to a signed-out phone
    await c.db.run('DELETE FROM sessions WHERE token_hash=?1 OR parent_hash=?1', c.session.token_hash); return { ok: true, clear: true };
  });
  r('GET', '/me', 'user', async (c) => ({ user: me(c.user), unread: (await c.db.one('SELECT COUNT(*) n FROM notifications WHERE user_id=? AND read_at IS NULL', c.user.id)).n,
    families: await c.db.all(`SELECT f.id,f.name,f.image,m.role,m.status FROM members m JOIN families f ON f.id=m.family_id WHERE m.user_id=? AND m.status IN ('active','pending') AND f.status='active' ORDER BY m.joined_at`, c.user.id) }));
  r('PUT', '/me', 'user', async (c) => {
    const b = c.body, u = c.user;
    await c.db.run('UPDATE users SET name=?,avatar=?,lang=?,large_text=?,email=?,sos_message=? WHERE id=?', u.kind === 'child' || b.name === undefined ? u.name : str(b.name, 60, 'name'),
      b.avatar === undefined ? u.avatar : image(b.avatar), b.lang ? one(b.lang, ['ur', 'en'], 'lang') : u.lang, b.large_text === undefined ? u.large_text : b.large_text ? 1 : 0, b.email === undefined || u.kind === 'child' ? u.email : !b.email ? null : /^[^\s@<>",;]+@[^\s@<>",;]+\.[a-z]{2,}$/i.test(b.email) && b.email.length <= 120 ? b.email.toLowerCase() : bad('email_invalid'),
      b.sos_message === undefined ? u.sos_message : str(b.sos_message, 200, 'message', { optional: true }), u.id);
    return { user: me(await c.db.one('SELECT * FROM users WHERE id=?', u.id)) };
  });
  r('POST', '/me/password', 'user', async (c) => {
    await limit(c, `pw:${c.user.id}`, 10, HOUR); if (c.user.kind === 'child') deny('guardian_managed');
    if (!(await checkPassword(c.env, String(c.body.old || ''), c.user.pass_hash))) throw new Fail(401, 'wrong_login');
    await c.db.run('UPDATE users SET pass_hash=? WHERE id=?', await hashPassword(c.env, password(c.body.password)), c.user.id);
    await c.db.run("DELETE FROM sessions WHERE kind='user' AND subject_id=? AND token_hash<>? AND COALESCE(parent_hash,'')<>?", c.user.id, c.session.token_hash, c.session.token_hash);
    await audit(c, 'password.changed'); return { recovery_code: await recovery(c, c.user.id) };
  });
  r('GET', '/me/export', 'user', async (c) => {
    if (c.user.kind === 'child') deny('guardian_managed'); await limit(c, `exp:${c.user.id}`, 5, DAY);
    const g = (t, cols = '*') => c.db.all(`SELECT ${cols} FROM ${t} WHERE user_id=?`, c.user.id);
    return { exported_at: new Date(c.now).toISOString(), account: me(c.user), memberships: await g('members'), sharing: await g('shares'), locations: await g('locations'), contacts: await g('contacts'), sos: await g('sos'),
      checkins: await g('checkins'), schedules: await g('schedules'), journeys: await g('journeys'), devices: await g('devices', 'id,platform,model,app_version,battery,last_seen'), notifications: await g('notifications'), tickets: await g('tickets') };
  });
  r('DELETE', '/me', 'user', async (c) => {
    await limit(c, `del:${c.user.id}`, 5, HOUR);
    if (c.user.kind === 'child') deny('guardian_managed');
    if (!(await checkPassword(c.env, String(c.body.password || ''), c.user.pass_hash))) throw new Fail(401, 'wrong_login');
    const owned = await c.db.all("SELECT id FROM families WHERE owner_id=? AND status<>'archived'", c.user.id);
    for (const f of owned) if ((await c.db.one("SELECT COUNT(*) n FROM members WHERE family_id=? AND status='active' AND user_id<>?", f.id, c.user.id)).n) throw new Fail(409, 'transfer_first');
    for (const f of owned) await c.db.run("UPDATE families SET status='archived', name='-', image=NULL WHERE id=?", f.id);
    await eraseUser(c, c.user.id); return { ok: true, clear: true };
  });

  // ---- families ----
  r('POST', '/families', 'user', async (c) => {
    if (c.user.kind !== 'adult') deny('guardian_managed'); await limit(c, `fam:${c.user.id}`, 5, DAY);
    const f = id(); await c.db.batch([
      c.db.p('INSERT INTO families (id,name,image,owner_id,created_at) VALUES (?,?,?,?,?)', f, str(c.body.name, 60, 'name'), image(c.body.image), c.user.id, c.now),
      c.db.p("INSERT INTO members (family_id,user_id,role,status,joined_at) VALUES (?,?,'owner','active',?)", f, c.user.id, c.now)]);
    await audit(c, 'family.created', f); return { id: f };
  });
  r('PUT', '/families/:fid', 'guard', async (c) => {
    const f = c.family, b = c.body, nums = b.local_numbers === undefined ? J(f.local_numbers, []) : (Array.isArray(b.local_numbers) ? b.local_numbers.slice(0, 12) : []).map((x) => ({ name: str(x.name, 40, 'name'), phone: /^\+?[\d-]{3,16}$/.test(x.phone || '') ? x.phone : bad('phone_invalid') }));
    await c.db.run('UPDATE families SET name=?,image=?,history_days=?,tz_offset=?,local_numbers=? WHERE id=?', b.name === undefined ? f.name : str(b.name, 60, 'name'), b.image === undefined ? f.image : image(b.image),
      b.history_days === undefined ? f.history_days : int(b.history_days, 0, 90, 'history_days'), b.tz_offset === undefined ? f.tz_offset : int(b.tz_offset, -720, 840, 'tz_offset'), JSON.stringify(nums), f.id);
    await audit(c, 'family.updated', f.id); return { ok: true };
  });
  r('POST', '/families/:fid/transfer', 'owner', async (c) => {
    const m = await subject(c, c.body.user_id); if (m.kind !== 'adult' || m.role === 'caregiver' || m.user_id === c.user.id) bad('user_invalid');
    await c.db.batch([c.db.p("UPDATE members SET role='guardian' WHERE family_id=? AND user_id=?", c.family.id, c.user.id), c.db.p("UPDATE members SET role='owner' WHERE family_id=? AND user_id=?", c.family.id, m.user_id),
      c.db.p('UPDATE families SET owner_id=? WHERE id=?', m.user_id, c.family.id)]);
    await audit(c, 'family.transferred', c.family.id, m.user_id); return { ok: true };
  });
  r('POST', '/families/:fid/invites', 'guard', async (c) => {
    const role = one(c.body.role, ['guardian', 'adult', 'elder', 'caregiver'], 'role'); if (role === 'guardian' && c.m.role !== 'owner') deny('owner_only');
    await limit(c, `inv:${c.family.id}`, 30, DAY); const k = code(10), i = id();
    await c.db.run('INSERT INTO invites (id,family_id,code_hash,role,created_by,created_at,expires_at,uses_left) VALUES (?,?,?,?,?,?,?,?)', i, c.family.id, await sha(k), role, c.user.id, c.now, c.now + 3 * DAY, 1);
    await audit(c, 'invite.created', c.family.id, role); return { id: i, code: k, role, expires_at: c.now + 3 * DAY };
  });
  r('GET', '/families/:fid/invites', 'guard', async (c) => ({ invites: await c.db.all('SELECT id,role,created_at,expires_at FROM invites WHERE family_id=? AND revoked_at IS NULL AND uses_left>0 AND expires_at>?', c.family.id, c.now) }));
  r('DELETE', '/families/:fid/invites/:x', 'guard', async (c) => ({ ok: !!(await c.db.run('UPDATE invites SET revoked_at=? WHERE id=? AND family_id=?', c.now, c.p.x, c.family.id)) }));
  r('POST', '/join', 'user', async (c) => {
    if (c.user.kind !== 'adult') deny('guardian_managed'); await limit(c, `join:${c.user.id}`, 10, HOUR); await limit(c, `join-ip:${c.ip}`, 100, HOUR);
    const h = await sha(String(c.body.code || '').toUpperCase().replace(/[^A-Z0-9]/g, ''));
    const i = await c.db.one("SELECT i.*, f.name fname FROM invites i JOIN families f ON f.id=i.family_id WHERE i.code_hash=? AND i.revoked_at IS NULL AND i.uses_left>0 AND i.expires_at>? AND f.status='active'", h, c.now);
    if (!i) throw new Fail(404, 'invite_invalid');
    const old = await c.db.one('SELECT status FROM members WHERE family_id=? AND user_id=?', i.family_id, c.user.id); if (old && old.status !== 'removed') throw new Fail(409, 'already_member');
    if (!(await c.db.run('UPDATE invites SET uses_left=uses_left-1 WHERE id=? AND uses_left>0', i.id))) throw new Fail(404, 'invite_invalid');
    await c.db.run(`INSERT INTO members (family_id,user_id,role,status,joined_at) VALUES (?,?,?,'pending',?) ON CONFLICT(family_id,user_id) DO UPDATE SET role=excluded.role,status='pending',care_for='[]',prefs='{}',joined_at=excluded.joined_at`, i.family_id, c.user.id, i.role, c.now);
    const g = (await membersOf(c, i.family_id)).filter(isGuard).map((m) => m.user_id);
    await notify(c, g, { family: { id: i.family_id }, cat: 'member', key: 'join_request', params: { name: c.user.name, family: i.fname }, dedupe: `join:${i.id}` });
    await audit(c, 'member.requested', i.family_id); return { status: 'pending', family: i.fname };
  });
  r('GET', '/families/:fid/pending', 'guard', async (c) => ({ pending: await c.db.all("SELECT u.id,u.name,u.phone,m.role,m.joined_at FROM members m JOIN users u ON u.id=m.user_id WHERE m.family_id=? AND m.status='pending' AND u.status='active'", c.family.id) }));
  r('POST', '/families/:fid/pending/:uid', 'guard', async (c) => {
    const p = await c.db.one("SELECT role FROM members WHERE family_id=? AND user_id=? AND status='pending'", c.family.id, c.p.uid) || missing();
    if (c.body.approve !== true) { await c.db.run("UPDATE members SET status='removed' WHERE family_id=? AND user_id=?", c.family.id, c.p.uid); await audit(c, 'member.refused', c.family.id, c.p.uid); return { ok: true }; }
    if (p.role === 'guardian' && c.m.role !== 'owner') deny('owner_only'); await roomFor(c, c.family.id);
    await c.db.run("UPDATE members SET status='active', joined_at=? WHERE family_id=? AND user_id=?", c.now, c.family.id, c.p.uid);
    await notify(c, [c.p.uid], { family: c.family, cat: 'member', key: 'joined', params: { family: c.family.name } }); await audit(c, 'member.approved', c.family.id, c.p.uid); return { ok: true };
  });
  r('POST', '/families/:fid/children', 'guard', async (c) => {
    await limit(c, `child:${c.family.id}`, 10, DAY); await roomFor(c, c.family.id); const l = String(c.body.login || '').trim().toLowerCase(); if (!/^[a-z][a-z0-9._]{3,23}$/.test(l)) bad('username_invalid');
    if (c.body.guardian_consent !== true) bad('guardian_consent_required');
    const uid = id(), hash = await hashPassword(c.env, password(c.body.password));
    if (!(await c.db.run("INSERT INTO users (id,login,name,kind,age_band,pass_hash,lang,created_at) VALUES (?,?,?,'child',?,?,?,?) ON CONFLICT(login) DO NOTHING", uid, l, str(c.body.name, 60, 'name'), one(c.body.age_band, ['under13', 'teen'], 'age_band'), hash, c.user.lang, c.now))) throw new Fail(409, 'username_in_use');
    await c.db.run("INSERT INTO members (family_id,user_id,role,status,joined_at) VALUES (?,?,'child','active',?)", c.family.id, uid, c.now); await audit(c, 'child.created', c.family.id, uid); return { id: uid };
  });
  r('PUT', '/families/:fid/members/:uid', 'guard', async (c) => {
    const m = await subject(c, c.p.uid), b = c.body;
    if (b.role !== undefined && b.role !== m.role) {
      if (m.role === 'owner' || m.kind === 'child') bad('role_invalid'); one(b.role, ['guardian', 'adult', 'elder', 'caregiver'], 'role');
      if ((b.role === 'guardian' || m.role === 'guardian') && c.m.role !== 'owner') deny('owner_only');
      await c.db.run('UPDATE members SET role=? WHERE family_id=? AND user_id=?', b.role, c.family.id, m.user_id); await audit(c, 'member.role', c.family.id, { uid: m.user_id, role: b.role });
    }
    if (b.care_for !== undefined) await c.db.run('UPDATE members SET care_for=? WHERE family_id=? AND user_id=?', JSON.stringify(onlyMembers(await membersOf(c, c.family.id), b.care_for, m.user_id)), c.family.id, m.user_id);
    if (m.kind === 'child') {
      if (b.child_can_pause !== undefined) await c.db.run('UPDATE members SET child_can_pause=? WHERE family_id=? AND user_id=?', b.child_can_pause ? 1 : 0, c.family.id, m.user_id);
      if (b.name !== undefined) await c.db.run('UPDATE users SET name=? WHERE id=?', str(b.name, 60, 'name'), m.user_id);
      if (b.password !== undefined) { await c.db.run('UPDATE users SET pass_hash=? WHERE id=?', await hashPassword(c.env, password(b.password)), m.user_id); await c.db.run("DELETE FROM sessions WHERE kind='user' AND subject_id=?", m.user_id); await audit(c, 'child.password', c.family.id, m.user_id); }
    } else if (b.password !== undefined || b.name !== undefined) deny();
    return { ok: true };
  });
  r('DELETE', '/families/:fid/members/:uid', 'member', async (c) => {
    const m = await subject(c, c.p.uid), self = m.user_id === c.user.id;
    if (m.role === 'owner') throw new Fail(409, 'transfer_first');
    if (self ? c.user.kind === 'child' : !isGuard(c.m) || (m.role === 'guardian' && c.m.role !== 'owner')) deny();
    await closeMembership(c, c.family.id, m.user_id, self ? 'self' : c.user.id);
    if (m.kind === 'child' && !(await c.db.one("SELECT 1 x FROM members WHERE user_id=? AND status='active'", m.user_id))) await eraseUser(c, m.user_id);
    return { ok: true };
  });
  r('PUT', '/families/:fid/prefs', 'member', async (c) => {
    const p = {}; for (const k of CATS) if (c.body[k] === false && !['sos', 'support', 'member'].includes(k)) p[k] = false;
    await c.db.run('UPDATE members SET prefs=? WHERE family_id=? AND user_id=?', JSON.stringify(p), c.family.id, c.user.id); return { prefs: p };
  });

  // ---- location-sharing consent ----
  r('PUT', '/families/:fid/share', 'member', async (c) => {
    const b = c.body, m = await subject(c, b.user_id || c.user.id), state = one(b.state, ['active', 'paused', 'stopped'], 'state'), self = m.user_id === c.user.id;
    const old = await c.db.one('SELECT * FROM shares WHERE family_id=? AND user_id=?', c.family.id, m.user_id);
    if (!manages(c, m)) {
      const childOwn = self && c.m.child_can_pause && old && old.state !== 'stopped' && state !== 'stopped';
      if (!childOwn) deny(self ? 'guardian_managed' : 'adult_controls_own_location');
      await c.db.run('UPDATE shares SET state=? WHERE family_id=? AND user_id=?', state, c.family.id, m.user_id); await audit(c, `share.${state}`, c.family.id, m.user_id); return { ok: true };
    }
    if (state !== 'active') { await c.db.run('UPDATE shares SET state=? WHERE family_id=? AND user_id=?', state, c.family.id, m.user_id); await audit(c, `share.${state}`, c.family.id, m.user_id); return { ok: true }; }
    if (b.consent !== true) bad('consent_required');
    const all = await membersOf(c, c.family.id), aud = Array.isArray(b.audience) ? onlyMembers(all, b.audience, m.user_id) : one(b.audience ?? 'guardians', ['guardians', 'all'], 'audience');
    if (Array.isArray(aud) && !aud.length) bad('audience_empty');
    const exp = b.minutes == null ? null : c.now + int(b.minutes, 5, 60 * 24 * 90, 'minutes') * MIN;
    await c.db.run(`INSERT INTO shares (family_id,user_id,state,audience,started_at,expires_at,consent_by,consent_at,consent_version) VALUES (?1,?2,'active',?3,?4,?5,?6,?4,?7)
      ON CONFLICT(family_id,user_id) DO UPDATE SET state='active',audience=?3,started_at=?4,expires_at=?5,consent_by=?6,consent_at=?4,consent_version=?7,offline_alerted=0`, c.family.id, m.user_id, JSON.stringify(aud), c.now, exp, c.user.id, CONSENT);
    if (!self) await notify(c, [m.user_id], { family: c.family, cat: 'member', key: 'share_on', params: { by: c.user.name } });
    await audit(c, 'share.active', c.family.id, { uid: m.user_id, aud, exp }); return { ok: true, expires_at: exp };
  });
  r('GET', '/families/:fid/members/:uid/history', 'member', async (c) => {
    const m = await subject(c, c.p.uid), s = await c.db.one('SELECT * FROM shares WHERE family_id=? AND user_id=?', c.family.id, m.user_id); if (!canSee(c.m, m, s, c.now)) deny('not_shared');
    const l = await limitsOf(c, c.family.id), days = Math.min(l.history_days, c.family.history_days);
    let from = Math.max(Number(c.q.get('from')) || 0, c.now - days * DAY); if (m.user_id !== c.user.id && m.kind !== 'child') from = Math.max(from, s.started_at); // nobody new sees older points
    return { days, points: await c.db.all("SELECT lat,lng,acc,ts FROM locations WHERE family_id=? AND user_id=? AND ctx='share' AND ts>=? ORDER BY ts DESC LIMIT 500", c.family.id, m.user_id, from) };
  });
  r('DELETE', '/families/:fid/members/:uid/history', 'member', async (c) => {
    if (!manages(c, await subject(c, c.p.uid))) deny(); const n = await c.db.run("DELETE FROM locations WHERE family_id=? AND user_id=? AND ctx<>'sos'", c.family.id, c.p.uid); await audit(c, 'history.deleted', c.family.id, c.p.uid); return { deleted: n };
  });

  // ---- dashboard ----
  r('GET', '/families/:fid/overview', 'member', async (c) => {
    const f = c.family, F = f.id, all = await membersOf(c, F), g = isGuard(c.m), uid = c.user.id;
    const [shares, locs, devs, checks, sos, jour, zones, rules, sched] = await Promise.all([
      c.db.all('SELECT * FROM shares WHERE family_id=?', F),
      c.db.all(`SELECT l.* FROM members m JOIN locations l ON l.id=(SELECT id FROM locations WHERE family_id=m.family_id AND user_id=m.user_id AND ctx='share' ORDER BY ts DESC LIMIT 1) WHERE m.family_id=? AND m.status='active'`, F),
      c.db.all(`SELECT d.* FROM devices d JOIN members m ON m.user_id=d.user_id WHERE m.family_id=? AND m.status='active' ORDER BY d.last_seen`, F),
      c.db.all(`SELECT k.id,k.user_id,k.kind,k.note,k.made_at,k.received_at,k.recipients FROM checkins k WHERE k.family_id=? AND k.made_at>? ORDER BY k.made_at DESC LIMIT 200`, F, c.now - 7 * DAY),
      c.db.all(`SELECT * FROM sos WHERE family_id=? AND status='active'`, F),
      c.db.all(`SELECT * FROM journeys WHERE family_id=? AND status='active'`, F),
      c.db.all('SELECT id,name,kind,lat,lng,radius FROM zones WHERE family_id=? AND archived_at IS NULL', F),
      c.db.all('SELECT r.* FROM zone_rules r JOIN zones z ON z.id=r.zone_id WHERE z.family_id=? AND z.archived_at IS NULL', F),
      c.db.all('SELECT * FROM schedules WHERE family_id=? AND enabled=1', F)]);
    const by = (l) => Object.fromEntries(l.map((x) => [x.user_id, x])), S = by(shares), L = by(locs), D = by(devs);
    const members = all.filter((m) => listed(c.m, m)).map((m) => {
      const s = S[m.user_id], own = m.user_id === uid, see = canSee(c.m, m, s, c.now), on = shareOn(s, c.now), l = L[m.user_id], d = D[m.user_id];
      const locOk = l && see && (own || m.kind === 'child' || l.ts >= s.started_at);
      const o = { id: m.user_id, name: m.name, avatar: m.avatar, role: m.role, kind: m.kind, age_band: m.age_band, me: own, phone: m.kind === 'adult' ? m.phone : null, can_manage: manages(c, m),
        sharing: own || see || (g && m.kind === 'child') ? { state: !s ? 'stopped' : on ? 'active' : s.state === 'active' ? 'stopped' : s.state, expires_at: s?.expires_at || null, since: s?.started_at || null, audience: own || manages(c, m) ? J(s?.audience, null) : undefined } : { state: 'hidden' },
        location: locOk ? { lat: l.lat, lng: l.lng, acc: l.acc, ts: l.ts, age_s: Math.max(0, Math.round((c.now - l.ts) / 1000)), fresh: c.now - l.ts < 3 * MIN ? 'live' : c.now - l.ts < 20 * MIN ? 'recent' : 'old' } : null,
        device: d && (own || see) ? { battery: d.battery, last_seen: d.last_seen, last_sync: d.last_sync, online: c.now - d.last_seen < 20 * MIN, network: d.network, loc_perm: d.loc_perm, loc_service: d.loc_service === null ? null : !!d.loc_service, notif_perm: d.notif_perm === null ? null : !!d.notif_perm, app_version: d.app_version } : null };
      const k = checks.find((x) => x.user_id === m.user_id && (own || J(x.recipients, []).includes(uid))); o.checkin = k ? { kind: k.kind, note: k.note, made_at: k.made_at } : null;
      if (g || own) { o.login = own || m.kind === 'child' ? m.login : undefined; o.child_can_pause = m.kind === 'child' ? !!m.child_can_pause : undefined; o.care_for = m.role === 'caregiver' ? m.care_for : undefined; }
      return o;
    });
    const recips = sos.length ? await c.db.all(`SELECT r.*, u.name FROM sos_recipients r JOIN users u ON u.id=r.user_id WHERE r.sos_id IN (SELECT value FROM json_each(?))`, JSON.stringify(sos.map((x) => x.id))) : [];
    const nm = (x) => all.find((m) => m.user_id === x)?.name || '';
    const seen = new Set(members.map((m) => m.id));
    const mySos = sos.find((x) => x.user_id === uid), mySms = mySos ? await smsState(c, mySos.id) : [];
    const emergencies = sos.filter((x) => seen.has(x.user_id)).map((x) => {
      const rs = recips.filter((q) => q.sos_id === x.id), full = x.user_id === uid || rs.some((q) => q.user_id === uid);
      return { id: x.id, user_id: x.user_id, name: nm(x.user_id), pressed_at: x.pressed_at, status: x.status, full, message: full ? x.message : null, location: full && x.lat !== null ? { lat: x.lat, lng: x.lng, acc: x.acc, ts: x.loc_ts } : null,
        sms: x.user_id === uid ? mySms : undefined, my_ack: !!rs.find((q) => q.user_id === uid)?.ack_at, recipients: full ? rs.map((q) => ({ name: q.name, level: q.level, status: q.ack_at ? 'acknowledged' : q.delivered_at ? 'delivered' : 'queued', at: q.ack_at || q.delivered_at || q.queued_at, note: q.ack_note })) : [] };
    });
    const journeys = [];
    for (const j of jour) { const cs = J(j.contacts, []); if (j.user_id !== uid && !cs.includes(uid)) continue;
      journeys.push({ id: j.id, user_id: j.user_id, name: nm(j.user_id), from_label: j.from_label, dest_label: j.dest_label, dest: j.dest_lat === null ? null : { lat: j.dest_lat, lng: j.dest_lng }, started_at: j.started_at, eta_at: j.eta_at, overdue: !!j.overdue_at, contacts: cs.map(nm),
        location: await c.db.one("SELECT lat,lng,acc,ts FROM locations WHERE family_id=? AND user_id=? AND ctx='journey' AND ctx_id=? ORDER BY ts DESC LIMIT 1", F, j.user_id, j.id) }); }
    const seeRule = (x) => x.user_id === uid || (g && (all.find((m) => m.user_id === x.user_id)?.kind === 'child' || (x.accepted && canSee(c.m, all.find((m) => m.user_id === x.user_id) || {}, S[x.user_id], c.now))));
    return { now: c.now, family: { id: F, name: f.name, image: f.image, history_days: f.history_days, tz_offset: f.tz_offset, local_numbers: J(f.local_numbers, []) }, my_role: c.m.role, prefs: J(c.m.prefs, {}), plan: await limitsOf(c, F), members, sos: emergencies, journeys,
      zones: zones.filter((z) => g || rules.some((x) => x.zone_id === z.id && x.user_id === uid)).map((z) => ({ ...z, rules: rules.filter((x) => x.zone_id === z.id && (g || x.user_id === uid)).map((x) => ({ user_id: x.user_id, name: nm(x.user_id), arrive: !!x.arrive, depart: !!x.depart, days: x.days, from: x.from_time, to: x.to_time, notify: J(x.notify, []), accepted: !!x.accepted, state: seeRule(x) ? x.state : 'unknown', state_at: seeRule(x) ? x.state_at : null })) })),
      schedules: sched.filter((x) => x.user_id === uid || (g && (x.created_by === uid || all.find((m) => m.user_id === x.user_id)?.kind === 'child')) || x.created_by === uid).map((x) => ({ ...x, name: nm(x.user_id), by: nm(x.created_by), accepted: !!x.accepted })),
      checkins: checks.filter((k) => k.user_id === uid || J(k.recipients, []).includes(uid)).slice(0, 50).map((k) => ({ id: k.id, user_id: k.user_id, name: nm(k.user_id), kind: k.kind, note: k.note, made_at: k.made_at, received_at: k.received_at })),
      pending: g ? (await c.db.one("SELECT COUNT(*) n FROM members WHERE family_id=? AND status='pending'", F)).n : 0,
      unread: (await c.db.one('SELECT COUNT(*) n FROM notifications WHERE user_id=? AND read_at IS NULL', uid)).n };
  });

  // ---- alert center ----
  const list = async (c, where, lim) => { const tpl = await templates(c); return (await c.db.all(`SELECT n.*, COALESCE(f.tz_offset,300) tz FROM notifications n LEFT JOIN families f ON f.id=n.family_id WHERE n.user_id=? AND ${where} ORDER BY n.created_at DESC LIMIT ${lim}`, c.user.id)).map((n) => render(tpl, n, c.user.lang, n.tz)); };
  r('GET', '/alerts', 'user', async (c) => ({ alerts: await list(c, '1=1', 100) }));
  r('GET', '/device/alerts', 'device', async (c) => ({ alerts: await list(c, `n.delivered_at IS NULL AND n.created_at>${c.now - DAY}`, 30) }));
  r('POST', '/alerts/ack', 'device', async (c) => { const ids = Array.isArray(c.body.ids) ? c.body.ids.slice(0, 200).filter((x) => typeof x === 'string') : bad('ids_invalid'); await delivered(c, c.user.id, ids, c.body.read === true && c.session.scope === 'full'); return { ok: true }; });

  // ---- emergency contacts (belong to a person; a child's are set by a guardian) ----
  r('GET', '/contacts', 'user', async (c) => { const w = await wardOrSelf(c, c.q.get('user_id')); return { can_edit: w.edit, contacts: await c.db.all(`SELECT k.id,k.name,k.phone,k.relation,k.level,k.verified_at, EXISTS(SELECT 1 FROM users u JOIN members a ON a.user_id=u.id AND a.status='active' JOIN members b ON b.family_id=a.family_id AND b.user_id=k.user_id AND b.status='active' WHERE u.phone=k.phone AND u.status='active') in_app
    FROM contacts k WHERE k.user_id=? ORDER BY CASE k.level WHEN 'primary' THEN 1 WHEN 'secondary' THEN 2 WHEN 'caregiver' THEN 3 ELSE 4 END`, w.id) }; });
  const contactFields = (b) => [str(b.name, 60, 'name'), phone(b.phone), str(b.relation, 40, 'relation', { optional: true }), one(b.level, ['primary', 'secondary', 'family', 'caregiver'], 'level')];
  r('POST', '/contacts', 'user', async (c) => {
    const w = await wardOrSelf(c, c.body.user_id); if (!w.edit) deny('guardian_managed'); const f = contactFields(c.body), i = id();
    if ((await c.db.one('SELECT COUNT(*) n FROM contacts WHERE user_id=?', w.id)).n >= 15) bad('contacts_full');
    await c.db.run('INSERT INTO contacts (id,user_id,name,phone,relation,level,verified_at,created_at) VALUES (?,?,?,?,?,?,?,?)', i, w.id, ...f, c.body.verified === true ? c.now : null, c.now); return { id: i };
  });
  const own = async (c) => { const k = await c.db.one('SELECT * FROM contacts WHERE id=?', c.p.x) || missing(); const w = await wardOrSelf(c, k.user_id); if (!w.edit) deny('guardian_managed'); return k; };
  r('PUT', '/contacts/:x', 'user', async (c) => { const k = await own(c), f = contactFields({ ...k, ...c.body }); await c.db.run('UPDATE contacts SET name=?,phone=?,relation=?,level=?,verified_at=? WHERE id=?', ...f, c.body.verified === true ? c.now : f[1] !== k.phone ? null : k.verified_at, k.id); return { ok: true }; });
  r('DELETE', '/contacts/:x', 'user', async (c) => { const k = await own(c); await c.db.run('DELETE FROM contacts WHERE id=?', k.id); return { ok: true }; });

  // ---- support + plans for families ----
  r('GET', '/tickets', 'user', async (c) => ({ tickets: await c.db.all('SELECT * FROM tickets WHERE user_id=? ORDER BY updated_at DESC LIMIT 50', c.user.id) }));
  r('POST', '/tickets', 'user', async (c) => {
    await limit(c, `tic:${c.user.id}`, 10, DAY); const t = id();
    await c.db.batch([c.db.p("INSERT INTO tickets (id,user_id,cat,subject,status,created_at,updated_at) VALUES (?,?,?,?,'open',?,?)", t, c.user.id, one(c.body.cat, ['technical', 'recovery', 'membership', 'location', 'sos', 'subscription', 'privacy', 'complaint'], 'cat'), str(c.body.subject, 120, 'subject'), c.now, c.now),
      c.db.p("INSERT INTO ticket_msgs (id,ticket_id,author_kind,author_id,body,created_at) VALUES (?,?,'user',?,?,?)", id(), t, c.user.id, str(c.body.body, 2000, 'body'), c.now)]); return { id: t };
  });
  const ticket = async (c) => (await c.db.one('SELECT * FROM tickets WHERE id=? AND user_id=?', c.p.x, c.user.id)) || missing();
  r('GET', '/tickets/:x', 'user', async (c) => ({ ticket: await ticket(c), messages: await c.db.all('SELECT author_kind,body,created_at FROM ticket_msgs WHERE ticket_id=? ORDER BY created_at', c.p.x) }));
  r('POST', '/tickets/:x', 'user', async (c) => { const t = await ticket(c); await limit(c, `ticm:${c.user.id}`, 40, DAY); await c.db.batch([c.db.p("INSERT INTO ticket_msgs (id,ticket_id,author_kind,author_id,body,created_at) VALUES (?,?,'user',?,?,?)", id(), t.id, c.user.id, str(c.body.body, 2000, 'body'), c.now), c.db.p("UPDATE tickets SET status='open',updated_at=? WHERE id=?", c.now, t.id)]); return { ok: true }; });
  r('GET', '/families/:fid/plans', 'guard', async (c) => ({ current: await limitsOf(c, c.family.id), open: await flag(c, 'subscriptions') && !!c.flags.subscriptions, instructions: await setting(c, 'payment_instructions'),
    plans: (await c.db.all("SELECT id,name,name_ur,price,currency,duration_days,trial_days,limits,is_default FROM plans WHERE status='active' ORDER BY sort")).map((p) => ({ ...p, limits: J(p.limits, {}) })),
    trial_used: !!(await c.db.one('SELECT 1 x FROM subscriptions WHERE family_id=? AND trial=1', c.family.id)), payments: await c.db.all('SELECT id,plan_id,amount,currency,method,reference,status,created_at FROM payments WHERE family_id=? ORDER BY created_at DESC LIMIT 20', c.family.id) }));
  r('POST', '/families/:fid/trial', 'owner', async (c) => {
    await flag(c, 'subscriptions'); if (!c.flags.subscriptions) deny('subscriptions_closed');
    const p = await c.db.one("SELECT * FROM plans WHERE id=? AND status='active' AND trial_days>0", c.body.plan_id) || missing(); if (await c.db.one('SELECT 1 x FROM subscriptions WHERE family_id=? AND trial=1', c.family.id)) throw new Fail(409, 'trial_used');
    await c.db.run("INSERT INTO subscriptions (id,family_id,plan_id,trial,starts_at,ends_at,status,created_at) VALUES (?,?,?,1,?,?,'active',?)", id(), c.family.id, p.id, c.now, c.now + p.trial_days * DAY, c.now); await audit(c, 'trial.started', c.family.id, p.id); return { ok: true };
  });
  r('POST', '/families/:fid/payments', 'guard', async (c) => {
    await flag(c, 'subscriptions'); if (!c.flags.subscriptions) deny('subscriptions_closed'); await limit(c, `pay:${c.family.id}`, 5, DAY);
    const p = await c.db.one("SELECT * FROM plans WHERE id=? AND status='active' AND is_default=0", c.body.plan_id) || missing(); if (!(p.price > 0)) bad('price_not_set'); const i = id();
    await c.db.run("INSERT INTO payments (id,family_id,plan_id,user_id,amount,currency,method,reference,status,created_at) VALUES (?,?,?,?,?,?,?,?,'pending',?)", i, c.family.id, p.id, c.user.id, p.price, p.currency, str(c.body.method, 40, 'method'), str(c.body.reference, 80, 'reference'), c.now); return { id: i, status: 'pending' };
  });
};
