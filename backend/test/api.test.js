// The 30 required areas (master prompt, section 24), against a real D1 database engine with simulated people and places.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start, uuid, MIN, HOUR, DAY, HOME, SCHOOL } from './kit.js';
let k; before(async () => { k = await start(); }); after(() => k.stop());
const keys = async (who) => (await k.alerts(who)).map((a) => a.key);

test('01 registration', async () => {
  const u = await k.user('Ayesha'); assert.match(u.recovery, /^(\w{4}-){3}\w{4}$/);
  const b = { name: 'X', phone: u.phone, password: 'password1', adult: true, accept_privacy: true };
  await k.call('POST', '/auth/register', { body: b, status: 409 }); await k.call('POST', '/auth/register', { body: { ...b, phone: '03001119999', adult: false }, status: 400 });
  await k.call('POST', '/auth/register', { body: { ...b, phone: '03001119999', password: 'short' }, status: 400 }); await k.call('POST', '/auth/register', { body: { ...b, phone: '12', }, status: 400 });
  const [row] = await k.sql('SELECT pass_hash,recovery_hash FROM users WHERE id=?', u.id); assert.ok(!row.pass_hash.includes('password1') && !row.recovery_hash.includes(u.recovery));
});
test('02 login, logout, lockout, recovery', async () => {
  const u = await k.user('Bilal'); k.ip = '10.9.0.1';
  await k.call('POST', '/auth/login', { body: { login: u.phone, password: 'wrong' }, status: 401 });
  const s = k.as((await k.call('POST', '/auth/login', { body: { login: '+92' + u.phone.slice(1), password: 'password1' } })).token); await s.get('/me'); await s.post('/auth/logout'); await s.get('/me', 401);
  const r = await k.call('POST', '/auth/recover', { body: { login: u.phone, recovery_code: u.recovery.toLowerCase(), password: 'newpass99' } }); assert.notEqual(r.recovery_code, u.recovery); await u.get('/me', 401);
  await k.call('POST', '/auth/recover', { body: { login: u.phone, recovery_code: u.recovery, password: 'newpass99' }, status: 401 });
  for (let i = 0; i < 10; i++) await k.call('POST', '/auth/login', { body: { login: u.phone, password: 'wrong' }, status: 401 }); await k.call('POST', '/auth/login', { body: { login: u.phone, password: 'newpass99' }, status: 429 });
});
test('03 family creation', async () => { const u = await k.user('Owner'), { id } = await u.post('/families', { name: 'Khan Family' }), me = await u.get('/me'); assert.deepEqual([me.families[0].id, me.families[0].role], [id, 'owner']); await u.post('/families', { name: '' }, 400); });
test('04 invitations: one use, expiry, revoke', async () => {
  const { fid, mom, sis } = await k.family(), a = await k.user('A'), b = await k.user('B'), i = await mom.post(`/families/${fid}/invites`, { role: 'adult' });
  await a.post('/join', { code: i.code.toLowerCase() }); await b.post('/join', { code: i.code }, 404); await b.post('/join', { code: 'AAAAAAAAAA' }, 404);
  const x = await mom.post(`/families/${fid}/invites`, { role: 'adult' }); await mom.del(`/families/${fid}/invites/${x.id}`); await b.post('/join', { code: x.code }, 404);
  const y = await mom.post(`/families/${fid}/invites`, { role: 'adult' }); k.now += 4 * DAY; await b.post('/join', { code: y.code }, 404); await sis.post(`/families/${fid}/invites`, { role: 'adult' }, 403);
});
test('05 nobody joins without approval', async () => {
  const { fid, mom, sis } = await k.family(), a = await k.user('A'), i = await mom.post(`/families/${fid}/invites`, { role: 'adult' }); assert.equal((await a.post('/join', { code: i.code })).status, 'pending');
  await a.get(`/families/${fid}/overview`, 404); await sis.post(`/families/${fid}/pending/${a.id}`, { approve: true }, 403); assert.ok((await keys(mom)).includes('join_request'));
  await mom.post(`/families/${fid}/pending/${a.id}`, { approve: true }); await a.get(`/families/${fid}/overview`);
});
test('06 roles and permissions', async () => {
  const { fid, mom, dad, sis, kid } = await k.family(); await dad.post(`/families/${fid}/invites`, { role: 'guardian' }, 403); await dad.put(`/families/${fid}/members/${sis.id}`, { role: 'guardian' }, 403);
  await sis.put(`/families/${fid}/members/${kid.id}`, { name: 'X' }, 403); await dad.del(`/families/${fid}/members/${mom.id}`, {}, 409); await sis.del(`/families/${fid}/members/${dad.id}`, {}, 403);
  const care = await k.join(mom, fid, await k.user('Nurse'), 'caregiver'); assert.deepEqual((await care.get(`/families/${fid}/overview`)).members.map((m) => m.name).sort(), ['Dad', 'Mom', 'Nurse']); // not the child, not Sis
  await mom.del(`/families/${fid}/members/${sis.id}`); await sis.get(`/families/${fid}/overview`, 404);
  const i = await mom.post(`/families/${fid}/invites`, { role: 'elder' }); await sis.post('/join', { code: i.code }); await sis.get(`/families/${fid}/overview`, 404); // coming back needs approval again
});
test('07 location needs consent, adults decide for themselves', async () => {
  const { fid, mom, dad, sis } = await k.family(); assert.equal((await k.at(sis, HOME)).stored, 0); assert.equal((await k.sql('SELECT COUNT(*) n FROM locations WHERE user_id=?', sis.id))[0].n, 0);
  await sis.put(`/families/${fid}/share`, { state: 'active' }, 400); assert.equal((await mom.put(`/families/${fid}/share`, { user_id: sis.id, state: 'active', consent: true }, 403)).error, 'adult_controls_own_location');
  await sis.put(`/families/${fid}/share`, { state: 'active', consent: true, audience: [mom.id] }); await k.at(sis, HOME);
  assert.ok((await k.see(mom, fid, sis)).location); const d = await k.see(dad, fid, sis); assert.equal(d.location, null); assert.equal(d.sharing.state, 'hidden'); assert.equal(d.device, null);
});
test('08 pause, stop, timed sharing', async () => {
  const { fid, mom, sis } = await k.family(), on = (o = {}) => sis.put(`/families/${fid}/share`, { state: 'active', consent: true, ...o }); await on(); await k.at(sis, HOME);
  await sis.put(`/families/${fid}/share`, { state: 'paused' }); assert.equal((await k.see(mom, fid, sis)).location, null); assert.equal((await k.at(sis, HOME)).stop, true);
  await on({ minutes: 15 }); k.now += MIN; await k.at(sis, HOME); assert.ok((await k.see(mom, fid, sis)).location); k.now += 15 * MIN; assert.equal((await k.see(mom, fid, sis)).location, null); assert.equal((await k.at(sis, HOME)).stored, 0);
  await k.tick(); assert.ok((await keys(sis)).includes('share_end')); await on(); await sis.put(`/families/${fid}/share`, { state: 'stopped' }); await mom.get(`/families/${fid}/members/${sis.id}/history`, 403);
});
test('09 location updates and history', async () => {
  const { fid, mom, dad, sis } = await k.family(); await sis.put(`/families/${fid}/share`, { state: 'active', consent: true });
  for (let i = 0; i < 3; i++) { k.now += 2 * MIN; await k.at(sis, { lat: HOME.lat + i / 1000, lng: HOME.lng }, { battery: 80 }); }
  assert.equal((await k.see(mom, fid, sis)).location.lat, HOME.lat + 0.002); assert.equal((await mom.get(`/families/${fid}/members/${sis.id}/history`)).points.length, 3);
  assert.equal((await k.at(sis, HOME, { ts: k.now - 3 * HOUR })).stored, 0, 'points taken before consent are refused'); await sis.post('/location', { points: [{ lat: 200, lng: 0, ts: k.now }] }, 400);
  await dad.del(`/families/${fid}/members/${sis.id}/history`, {}, 403); await sis.del(`/families/${fid}/members/${sis.id}/history`); assert.equal((await mom.get(`/families/${fid}/members/${sis.id}/history`)).points.length, 0);
});
test('10 an old location is never shown as live', async () => {
  const { fid, mom, sis } = await k.family(); await sis.put(`/families/${fid}/share`, { state: 'active', consent: true }); await k.at(sis, HOME);
  const f = async () => (await k.see(mom, fid, sis)).location.fresh; assert.equal(await f(), 'live'); k.now += 5 * MIN; assert.equal(await f(), 'recent'); k.now += HOUR; assert.equal(await f(), 'old');
});
const zoneFor = async (g, fid, who, rule = {}) => { const { id } = await g.post(`/families/${fid}/zones`, { name: 'School', kind: 'school', ...SCHOOL, radius: 150 }); await g.put(`/families/${fid}/zones/${id}/rules/${who.id}`, rule); return id; };
test('11 safe-zone creation and limits', async () => {
  const { fid, mom, sis, kid } = await k.family(); await zoneFor(mom, fid, kid); await sis.post(`/families/${fid}/zones`, { name: 'Z', kind: 'home', ...HOME, radius: 150 }, 403); await mom.post(`/families/${fid}/zones`, { name: 'Z', kind: 'home', ...HOME, radius: 10 }, 400);
  await mom.post(`/families/${fid}/zones`, { name: 'Z', kind: 'home', ...HOME, radius: 150 }); assert.equal((await mom.post(`/families/${fid}/zones`, { name: 'Z3', kind: 'home', ...HOME, radius: 150 }, 402)).limit, 2);
});
test('12 safe-zone alerts, GPS noise, schedule, adult acceptance', async () => {
  const { fid, mom, dad, sis, kid } = await k.family(), z = await zoneFor(mom, fid, kid); await mom.put(`/families/${fid}/share`, { user_id: kid.id, state: 'active', consent: true });
  const go = async (p, o) => { k.now += 2 * MIN; await k.at(kid, p, o); }, n = async (key) => (await keys(mom)).filter((x) => x === key).length;
  await go(HOME); assert.equal(await n('zone_depart'), 0, 'first point only sets the state'); await go(SCHOOL); assert.equal(await n('zone_arrive'), 1); assert.ok(!(await keys(dad)).includes('zone_arrive'), 'only chosen people');
  await go({ lat: SCHOOL.lat + 0.0015, lng: SCHOOL.lng }, { acc: 80 }); await go(HOME, { acc: 900 }); assert.equal(await n('zone_depart'), 0, 'edge and rough points ignored'); await go(HOME); assert.equal(await n('zone_depart'), 1);
  await mom.put(`/families/${fid}/zones/${z}/rules/${kid.id}`, { from: '01:00', to: '01:05' }); await go(SCHOOL); assert.equal(await n('zone_arrive'), 1, 'outside the chosen hours');
  await sis.put(`/families/${fid}/share`, { state: 'active', consent: true }); assert.equal((await mom.put(`/families/${fid}/zones/${z}/rules/${sis.id}`, {})).needs_acceptance, true); k.now += MIN; await k.at(sis, HOME); k.now += MIN; await k.at(sis, SCHOOL); assert.equal(await n('zone_arrive'), 1);
  await sis.post(`/families/${fid}/zones/${z}/accept`); k.now += MIN; await k.at(sis, HOME); k.now += MIN; await k.at(sis, SCHOOL); assert.equal(await n('zone_arrive'), 2);
});
test('13 SOS activation, with location, repeat-safe, not limited by plan', async () => {
  const { fid, mom, sis } = await k.family(), id = uuid(), b = { id, ...HOME, acc: 20 }; await k.db.prepare("UPDATE plans SET status='disabled' WHERE id<>'free'").run();
  const s = await sis.post(`/families/${fid}/sos`, b); assert.equal(s.sos.status, 'active'); assert.equal((await sis.post(`/families/${fid}/sos`, b)).repeated, true); assert.equal((await sis.post(`/families/${fid}/sos`, { id: uuid() })).sos.id, id, 'one open emergency per person');
  k.now += MIN; await k.at(sis, SCHOOL); const o = await mom.get(`/families/${fid}/overview`); assert.equal(o.sos[0].location.lat, SCHOOL.lat); await k.db.prepare("UPDATE plans SET status='active'").run();
});
test('14 SOS goes to chosen contacts, then escalates', async () => {
  const { fid, mom, dad, sis } = await k.family(); await sis.post('/contacts', { name: 'Dad', phone: dad.phone, level: 'primary' }); const id = uuid(); await sis.post(`/families/${fid}/sos`, { id });
  assert.ok((await keys(dad)).includes('sos')); assert.ok(!(await keys(mom)).includes('sos')); const o = await mom.get(`/families/${fid}/overview`); assert.equal(o.sos[0].full, false); assert.equal(o.sos[0].location, null);
  await k.tick(3 * MIN); assert.ok((await keys(mom)).includes('sos')); assert.equal((await keys(dad)).filter((x) => x === 'sos').length, 1, 'no repeats');
});
test('15 delivered only after the device confirms; acknowledgement', async () => {
  const { fid, mom, dad, sis } = await k.family(), id = uuid(); let s = (await sis.post(`/families/${fid}/sos`, { id })).sos; assert.ok(s.recipients.length === 2 && s.recipients.every((r) => r.status === 'queued'));
  const did = uuid(), dev = k.as((await mom.post('/device/token', { id: did })).device_token), al = (await dev.get('/device/alerts')).alerts; await dev.post('/alerts/ack', { ids: al.map((a) => a.id) });
  const st = async () => Object.fromEntries((await sis.get(`/families/${fid}/sos/${id}`)).sos.recipients.map((r) => [r.name, r.status])); assert.deepEqual(await st(), { Mom: 'delivered', Dad: 'queued' });
  await dad.post(`/families/${fid}/sos/${id}/ack`, { note: 'Coming' }); assert.deepEqual(await st(), { Mom: 'delivered', Dad: 'acknowledged' }); assert.ok((await keys(sis)).includes('sos_ack')); const n = await k.sql('SELECT next_escalation_at e FROM sos WHERE id=?', id); assert.equal(n[0].e, null);
});
test('16 false alarm needs confirmation and tells everyone', async () => {
  const { fid, mom, sis } = await k.family(), id = uuid(); await sis.post(`/families/${fid}/sos`, { id }); await sis.post(`/families/${fid}/sos/${id}/close`, {}, 400); await sis.post(`/families/${fid}/sos/${id}/close`, { confirm: true });
  assert.ok((await keys(mom)).includes('sos_cancelled')); assert.equal((await mom.get(`/families/${fid}/sos`)).history[0].status, 'cancelled'); await assert.rejects(k.db.prepare('DELETE FROM sos WHERE id=?').bind(id).run(), /kept/);
});
test('17 check-ins reach guardians only', async () => {
  const { fid, mom, sis, kid } = await k.family(); assert.equal((await kid.post(`/families/${fid}/checkins`, { id: uuid(), kind: 'school' })).told, 2); assert.equal((await mom.get(`/families/${fid}/overview`)).checkins.length, 1); assert.equal((await sis.get(`/families/${fid}/overview`)).checkins.length, 0);
  await kid.post(`/families/${fid}/checkins`, { id: uuid(), kind: 'help' }); assert.ok((await keys(mom)).includes('help')); await kid.post(`/families/${fid}/checkins`, { id: uuid(), kind: 'nonsense' }, 400);
});
test('18 scheduled and missed check-ins', async () => {
  const { fid, mom, sis, kid } = await k.family(), hm = (t) => new Date(t + 5 * HOUR).toISOString().slice(11, 16), mk = (g, who) => g.post(`/families/${fid}/schedules`, { user_id: who.id, type: 'checkin', time: hm(k.now + 2 * MIN), grace_min: 10 });
  await mk(mom, kid); const a = await mk(mom, sis); assert.equal(a.needs_acceptance, true); await k.tick(3 * MIN); assert.ok((await keys(kid)).includes('checkin_due')); assert.ok(!(await keys(sis)).includes('checkin_due'), 'an adult must accept first');
  await k.tick(11 * MIN); assert.equal((await keys(mom)).filter((x) => x === 'checkin_missed').length, 1); await k.tick(MIN); assert.equal((await keys(mom)).filter((x) => x === 'checkin_missed').length, 1);
  await k.tick(DAY - 14 * MIN); await kid.post(`/families/${fid}/checkins`, { id: uuid(), kind: 'safe' }); await k.tick(15 * MIN); assert.equal((await keys(mom)).filter((x) => x === 'checkin_missed').length, 1, 'answered in time');
});
test('19 safe journey: only the chosen contact sees it; late warning', async () => {
  const { fid, mom, dad, sis } = await k.family(), id = uuid(); await sis.post(`/families/${fid}/journeys`, { id, contacts: [dad.id], dest_label: 'Bahawalpur', minutes: 30, consent: true }); k.now += MIN; await k.at(sis, HOME);
  assert.ok((await dad.get(`/families/${fid}/overview`)).journeys[0].location); assert.equal((await mom.get(`/families/${fid}/overview`)).journeys.length, 0); await k.tick(30 * MIN); assert.ok((await keys(sis)).includes('journey_due')); assert.ok(!(await keys(dad)).includes('journey_overdue'));
  await k.tick(10 * MIN); assert.ok((await keys(dad)).includes('journey_overdue')); await k.tick(7 * HOUR); assert.equal((await k.at(sis, HOME)).stop, true, 'collection ends by itself');
});
test('20 journey completion stops sharing', async () => {
  const { fid, dad, sis } = await k.family(), id = uuid(); await sis.post(`/families/${fid}/journeys`, { id, contacts: [dad.id], dest_label: 'Home', minutes: 30, consent: true }); assert.equal((await k.at(sis, HOME)).interval_s, 20);
  await sis.post(`/families/${fid}/journeys/${id}/end`, { result: 'arrived' }); assert.equal((await k.at(sis, HOME)).stop, true); assert.ok((await keys(dad)).includes('journey_arrived')); assert.equal((await dad.get(`/families/${fid}/overview`)).journeys.length, 0);
});
test('21 child account rules', async () => {
  const { fid, mom, sis, kid } = await k.family(); await mom.put(`/families/${fid}/share`, { user_id: kid.id, state: 'active', consent: true }); await k.at(kid, HOME); assert.ok((await keys(kid)).includes('share_on'), 'the child is told'); assert.equal((await k.see(kid, fid, kid)).sharing.state, 'active');
  await kid.put(`/families/${fid}/share`, { state: 'stopped' }, 403); await kid.put(`/families/${fid}/share`, { state: 'paused' }, 403); await mom.put(`/families/${fid}/members/${kid.id}`, { child_can_pause: true }); await kid.put(`/families/${fid}/share`, { state: 'paused' });
  await kid.post('/families', { name: 'x' }, 403); await kid.post('/join', { code: 'x' }, 403); await kid.post('/contacts', { name: 'S', phone: '03001234567', level: 'primary' }, 403); await sis.get(`/contacts?user_id=${kid.id}`, 403); await mom.post('/contacts', { user_id: kid.id, name: 'Nana', phone: '03001234567', level: 'primary' });
  assert.equal((await kid.get('/contacts')).contacts.length, 1); assert.equal((await k.see(sis, fid, kid)).location, null); await kid.del('/me', { password: 'password1' }, 403); await kid.del(`/families/${fid}/members/${kid.id}`, {}, 403);
});
test('22 elderly care: caregiver, reminders, consent', async () => {
  const { fid, mom, sis } = await k.family(), gran = await k.join(mom, fid, await k.user('Dadi', 'ur'), 'elder'), care = await k.join(mom, fid, await k.user('Nurse'), 'caregiver'); await care.post(`/families/${fid}/schedules`, { user_id: gran.id, type: 'medication', title: 'Tablet', time: '10:00' }, 403);
  await mom.put(`/families/${fid}/members/${care.id}`, { care_for: [gran.id] }); const at = k.now + 5 * MIN, s = await care.post(`/families/${fid}/schedules`, { user_id: gran.id, type: 'medication', title: 'گولی', once_at: at }); assert.equal(s.needs_acceptance, true);
  await gran.post(`/families/${fid}/schedules/${s.id}/accept`); await k.tick(6 * MIN); const a = (await k.alerts(gran)).find((x) => x.key === 'reminder'); assert.equal(a.title, 'یاد دہانی: گولی');
  await gran.post(`/families/${fid}/sos`, { id: uuid() }); assert.ok((await keys(care)).includes('sos')); await gran.post(`/families/${fid}/checkins`, { id: uuid(), kind: 'safe' }); assert.ok((await keys(care)).includes('checkin')); assert.ok(!(await keys(sis)).includes('checkin'));
});
test('23 device status, low battery, offline, location off', async () => {
  const { fid, mom, dad, sis } = await k.family(), id = uuid(), d = (o) => sis.post('/device', { id, platform: 'android', ...o }); await sis.put(`/families/${fid}/share`, { state: 'active', consent: true, audience: [mom.id] });
  await d({ battery: 60, loc_perm: 'always', loc_service: true }); assert.equal((await k.see(mom, fid, sis)).device.battery, 60); await d({ battery: 12 }); await d({ battery: 11 }); assert.equal((await keys(mom)).filter((x) => x === 'low_battery').length, 1); assert.ok(!(await keys(dad)).includes('low_battery'));
  await d({ loc_service: false }); assert.ok((await keys(mom)).includes('loc_off')); await k.tick(50 * MIN); await k.tick(MIN); assert.equal((await keys(mom)).filter((x) => x === 'offline').length, 1); assert.equal((await k.see(mom, fid, sis)).device.online, false);
});
test('24 offline records arrive later with their true time', async () => {
  const { fid, mom, kid } = await k.family(), id = uuid(), made = k.now - 2 * HOUR; await kid.post(`/families/${fid}/checkins`, { id, kind: 'home', made_at: made }); const c = (await mom.get(`/families/${fid}/overview`)).checkins[0]; assert.equal(c.made_at, made); assert.equal(c.received_at, k.now);
  const s = await kid.post(`/families/${fid}/sos`, { id: uuid(), pressed_at: k.now - 5 * MIN }); assert.equal(s.sos.pressed_at, k.now - 5 * MIN);
});
test('24b a phone with a wrong clock still works', async () => {
  const { fid, mom, sis } = await k.family(); await sis.put(`/families/${fid}/share`, { state: 'active', consent: true }); for (const off of [-3 * HOUR, 3 * HOUR]) { k.now += MIN; const phone = k.now + off; assert.equal((await sis.post('/location', { now: phone, points: [{ ...HOME, acc: 9, ts: phone }] })).stored, 1); const l = (await k.see(mom, fid, sis)).location; assert.equal(l.ts, k.now); assert.equal(l.fresh, 'live'); }
});
test('25 synchronization: resending never duplicates; out-of-order points', async () => {
  const { fid, mom, sis } = await k.family(), id = uuid(); for (let i = 0; i < 3; i++) await sis.post(`/families/${fid}/checkins`, { id, kind: 'safe' }); assert.equal((await mom.get(`/families/${fid}/overview`)).checkins.length, 1);
  await sis.put(`/families/${fid}/share`, { state: 'active', consent: true }); k.now += 10 * MIN; const p = (m, lat) => ({ lat, lng: 72, acc: 10, ts: k.now - m * MIN }); await sis.post('/location', { points: [p(1, 29.1)] }); await sis.post('/location', { points: [p(5, 29.5), p(1, 29.1)] });
  assert.equal((await k.see(mom, fid, sis)).location.lat, 29.1); assert.equal((await k.sql('SELECT COUNT(*) n FROM locations WHERE user_id=?', sis.id))[0].n, 2);
});
const boss = async () => { if (!(await k.sql('SELECT id FROM staff WHERE is_super=1')).length) { await k.call('POST', '/admin/setup', { body: { setup_key: 'nope' }, status: 401 }); await k.call('POST', '/admin/setup', { body: { setup_key: 'test-setup-key-0123456789', email: 'boss@test', name: 'Boss', password: 'long-password-1' } }); } k.ip = '10.8.8.8'; return k.as((await k.call('POST', '/admin/login', { body: { email: 'boss@test', password: 'long-password-1' } })).token); };
test('26 subscriptions: price from admin, payment approval, expiry never blocks SOS', async () => {
  const b = await boss(), { fid, mom, sis } = await k.family(), pay = { plan_id: 'plus', method: 'JazzCash', reference: 'TX1' }; await mom.post(`/families/${fid}/payments`, pay, 403); await b.put('/admin/flags/subscriptions', { enabled: true }); assert.equal((await mom.post(`/families/${fid}/payments`, pay, 400)).error, 'price_not_set');
  await b.put('/admin/plans/plus', { price: 250, trial_days: 7 }); await mom.post(`/families/${fid}/trial`, { plan_id: 'plus' }); assert.equal((await mom.get(`/families/${fid}/plans`)).current.plan, 'plus'); await mom.post(`/families/${fid}/trial`, { plan_id: 'plus' }, 409); k.now += 8 * DAY; assert.equal((await mom.get(`/families/${fid}/plans`)).current.plan, 'free');
  const p = await mom.post(`/families/${fid}/payments`, pay); assert.equal((await mom.get(`/families/${fid}/plans`)).current.plan, 'free'); const b2 = await boss(); await b2.post(`/admin/payments/${p.id}`, { approve: true }); await b2.post(`/admin/payments/${p.id}`, { approve: true }, 409); assert.equal((await mom.get(`/families/${fid}/plans`)).current.plan, 'plus');
  k.now += 31 * DAY; await sis.get('/contacts'); assert.equal((await sis.post(`/families/${fid}/sos`, { id: uuid() })).sos.status, 'active');
});
test('27 admin permissions, no coordinates for staff, audit cannot be erased', async () => {
  const b = await boss(), { fid, mom, sis } = await k.family(); await sis.post(`/families/${fid}/sos`, { id: uuid(), ...HOME }); await b.post('/admin/staff', { email: 'help@test', name: 'Help', password: 'long-password-2', perms: ['support'] });
  const h = k.as((await k.call('POST', '/admin/login', { body: { email: 'help@test', password: 'long-password-2' } })).token); await h.get('/admin/tickets'); await h.get('/admin/users', 403); await h.get('/admin/staff', 403); await h.get(`/families/${fid}/overview`, 401); await mom.get('/admin/users', 401);
  for (const p of ['/admin/dashboard', '/admin/users', `/admin/families/${fid}`, '/admin/devices', '/admin/audit']) { const t = JSON.stringify(await b.get(p)); assert.ok(!t.includes(String(HOME.lat)) && !/"lat"|"lng"/.test(t), p); }
  await assert.rejects(k.db.prepare('DELETE FROM audit').run(), /append-only/); await b.put(`/admin/users/${sis.id}`, { status: 'disabled' }, 400); await b.put(`/admin/users/${sis.id}`, { status: 'disabled', reason: 'abuse' }); await sis.get('/me', 401);
});
test('28 family isolation: strangers get "not found" on every family route', async () => {
  const { routes } = await import('../src/index.js'), a = await k.family(), b = await k.family(), z = await zoneFor(b.mom, b.fid, b.kid), sid = uuid(); await b.sis.post(`/families/${b.fid}/sos`, { id: sid });
  let n = 0; for (const r of routes.filter((x) => x.path.includes(':fid'))) { n++; const path = r.path.replace(':fid', b.fid).replace(':uid', b.kid.id).replace(':x', r.path.includes('zones') ? z : sid); await k.call(r.method, path, { token: a.mom.token, status: 404 }); } assert.ok(n >= 35, String(n));
  await a.mom.get(`/families/${a.fid}/sos/${sid}`, 404); await a.mom.put(`/families/${a.fid}/zones/${z}`, { name: 'hack' }, 404); await a.mom.put(`/families/${a.fid}/zones/${z}/rules/${a.kid.id}`, {}, 404); await a.mom.get(`/families/${a.fid}/members/${b.kid.id}/history`, 404); await a.mom.get(`/contacts?user_id=${b.kid.id}`, 403);
  await a.sis.post(`/families/${a.fid}/journeys`, { id: uuid(), contacts: [b.mom.id], dest_label: 'X', minutes: 10, consent: true }, 400);
});
test('29 account deletion and export', async () => {
  const { fid, mom, dad, sis } = await k.family(); await sis.put(`/families/${fid}/share`, { state: 'active', consent: true }); await k.at(sis, HOME); await sis.post('/contacts', { name: 'D', phone: dad.phone, level: 'primary' }); await sis.post(`/families/${fid}/sos`, { id: uuid(), ...HOME });
  const x = await sis.get('/me/export'); assert.equal(x.locations.length, 1); assert.ok(!JSON.stringify(x).includes('pass_hash')); await sis.del('/me', { password: 'wrong' }, 401); await sis.del('/me', { password: 'password1' }); await sis.get('/me', 401);
  for (const t of ['locations', 'contacts', 'shares', 'devices', 'checkins', 'notifications']) assert.equal((await k.sql(`SELECT COUNT(*) n FROM ${t} WHERE user_id=?`, sis.id))[0].n, 0, t); assert.equal((await k.sql('SELECT lat FROM sos WHERE user_id=?', sis.id))[0].lat, null); assert.equal((await k.sql('SELECT phone,name FROM users WHERE id=?', sis.id))[0].phone, null);
  await mom.del('/me', { password: 'password1' }, 409); await mom.post(`/families/${fid}/transfer`, { user_id: dad.id }); await mom.del('/me', { password: 'password1' }); assert.equal((await dad.get('/me')).families[0].role, 'owner');
});
test('30 security and privacy controls', async () => {
  const { fid, mom, sis } = await k.family(); const r = (h) => k.call('POST', '/auth/logout', { token: mom.token, headers: h, raw: true }); assert.equal((await r({ 'x-sm': '0' })).status, 403); assert.equal((await r({ origin: 'https://evil.example' })).status, 403);
  const web = await k.call('POST', '/auth/login', { headers: { origin: 'https://app.test' }, body: { login: mom.phone, password: 'password1' }, raw: true }), ck = web.headers.get('set-cookie'); assert.match(ck, /HttpOnly; Secure; SameSite=Strict/); assert.ok(!(await web.text()).includes('token'));
  const dev = k.as((await sis.post('/device/token', { id: uuid() })).device_token); await dev.get('/me', 403); await dev.get(`/families/${fid}/overview`, 403); await dev.put('/me', {}, 403); await dev.post('/location', { points: [] });
  await sis.put(`/families/${fid}/share`, { state: 'active', consent: true }); await k.at(sis, HOME); await mom.put(`/families/${fid}`, { history_days: 1 }); await k.tick(3 * DAY, true); assert.equal((await k.sql('SELECT COUNT(*) n FROM locations WHERE user_id=?', sis.id))[0].n, 0, 'history is not kept forever');
  await sis.put('/me', { avatar: 'data:text/html;base64,AAAA' }, 400); for (let i = 0; i < 10; i++) { const id = uuid(); await sis.post(`/families/${fid}/sos`, { id }); await sis.post(`/families/${fid}/sos/${id}/close`, { confirm: true }); } assert.equal((await sis.post(`/families/${fid}/sos`, { id: uuid() }, 429)).error, 'too_many_requests');
});
test('31 push: Firebase accepted is not "delivered"; dead tokens are dropped', async () => {
  const q = await start({ fcm: true }), { fid, mom, sis } = await (async () => q.family())(); try {
    await mom.post('/device', { id: uuid(), platform: 'android', push_token: 'T1' }); const id = uuid(); await sis.post(`/families/${fid}/sos`, { id }); await new Promise((r) => setTimeout(r, 300)); const m = q.pushed.find((x) => x.message.data.cat === 'sos').message; assert.equal(m.token, 'T1'); assert.equal(m.android.priority, 'HIGH'); assert.ok(!JSON.stringify(m).includes('lat'));
    assert.equal((await sis.get(`/families/${fid}/sos/${id}`)).sos.recipients.find((r) => r.name === 'Mom').status, 'queued'); q.fcmStatus = 404; await sis.post(`/families/${fid}/checkins`, { id: uuid(), kind: 'safe' }); await new Promise((r) => setTimeout(r, 300)); assert.equal((await q.sql("SELECT push_token t FROM devices"))[0].t, null);
  } finally { await q.stop(); }
});
const rest = (ms = 250) => new Promise((r) => setTimeout(r, ms));
test('32 admin two-step sign-in: codes work once, lost phone can be reset by the Super Admin', async () => {
  const { codeAt } = await import('../src/totp.js'); assert.equal(await codeAt('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 1), '287082', 'RFC 6238 example');
  const b = await boss(); const { id } = await b.post('/admin/staff', { email: 'two@test', name: 'Two', password: 'long-password-3', perms: ['support'] }), inn = (o = {}, status) => k.call('POST', '/admin/login', { body: { email: 'two@test', password: 'long-password-3', ...o }, status }), s = k.as((await inn()).token), now = () => Math.floor(k.now / 30000);
  await s.post('/admin/totp/start', { password: 'wrong' }, 401); const { secret } = await s.post('/admin/totp/start', { password: 'long-password-3' }); assert.ok(!(await k.sql('SELECT totp_secret t FROM staff WHERE id=?', id))[0].t.includes(secret)); await s.post('/admin/totp/confirm', { code: '000000' }, 400); await s.post('/admin/totp/confirm', { code: await codeAt(secret, now()) });
  assert.equal((await inn({}, 401)).error, 'code_needed'); assert.equal((await inn({ code: await codeAt(secret, now()) }, 401)).error, 'wrong_code', 'used once already'); k.now += MIN; const code = await codeAt(secret, now()); await inn({ code }); await inn({ code }, 401); await b.put(`/admin/staff/${id}`, { reset_totp: true }); await inn();
});
test('33 browser push: empty wake-up call, safe addresses only, dead ones dropped, none after sign-out', async () => {
  const { generateKeyPairSync, verify } = await import('node:crypto'), pair = generateKeyPairSync('ec', { namedCurve: 'P-256' }), jwk = pair.privateKey.export({ format: 'jwk' }), q = await start({ bindings: { VAPID_PRIVATE_JWK: JSON.stringify(jwk) } }); try {
    const { fid, mom, dad, sis } = await q.family(), dev = uuid(), ep = 'https://fcm.googleapis.com/fcm/send/abc'; assert.equal((await q.call('GET', '/config')).vapid.length, 87); for (const bad of ['http://fcm.googleapis.com/x', 'https://evil.example/x', 'https://fcm.googleapis.com.evil.example/x', 'https://127.0.0.1/']) await mom.post('/device', { id: dev, web_push: bad }, 400);
    await mom.post('/device', { id: dev, web_push: ep }); await sis.post(`/families/${fid}/sos`, { id: uuid() }); await rest(); const w = q.woken.at(-1); assert.equal(w.url, ep); assert.equal(w.urgency, 'high'); const [, t] = /t=([^,]+)/.exec(w.auth), [h, p, s] = t.split('.'); assert.ok(verify('sha256', Buffer.from(`${h}.${p}`), { key: pair.publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url'))); assert.equal(JSON.parse(Buffer.from(p, 'base64url')).aud, 'https://fcm.googleapis.com');
    const d2 = uuid(); await dad.post('/device', { id: d2, web_push: ep + '2' }); await dad.post('/auth/logout', { device_id: d2 }); const n = q.woken.length; q.fcmStatus = 410; await sis.post(`/families/${fid}/checkins`, { id: uuid(), kind: 'safe' }); await rest(); assert.equal(q.woken.length, n + 1); assert.equal((await q.sql('SELECT web_push w FROM devices WHERE id=?', dev))[0].w, null);
  } finally { await q.stop(); }
});
test('34 SMS and email: off by default, only outside contacts, once, with place, "over" message, daily limit', async () => {
  const q = await start({ bindings: { SMS_GATEWAY_URL: 'https://sms.test/send', SMS_GATEWAY_TOKEN: 'x', EMAIL_API_URL: 'https://mail.test/send', EMAIL_API_KEY: 'x', EMAIL_FROM: 'a@b.pk' } }), on = (f) => q.db.prepare('UPDATE flags SET enabled=1 WHERE key=?').bind(f).run(); try {
    const { fid, mom, dad, sis } = await q.family(), sos = async (o = {}) => { const id = uuid(); await sis.post(`/families/${fid}/sos`, { id, ...o }); await rest(); return id; }, over = (id) => sis.post(`/families/${fid}/sos/${id}/close`, { confirm: true });
    await sis.post('/contacts', { name: 'Dad', phone: dad.phone, level: 'primary' }); await sis.post('/contacts', { name: 'Uncle', phone: '03331234567', level: 'secondary' }); await dad.put('/me', { email: 'Dad@Example.com' }); await dad.put('/me', { email: 'no' }, 400); await over(await sos(HOME)); assert.equal(q.sent.length, 0, 'switched off');
    await on('sms'); await on('email'); const id = await sos(); assert.equal(q.sent.filter((x) => x.url.includes('sms')).length, 0, 'waits for the place'); assert.deepEqual(q.sent.filter((x) => x.url.includes('mail'))[0].to, ['dad@example.com']); await q.at(sis, HOME); await rest(); await q.at(sis, SCHOOL); await q.tick(MIN); const s = q.sent.filter((x) => x.url.includes('sms')); assert.equal(s.length, 1); assert.equal(s[0].to, '+923331234567'); assert.match(s[0].text, /29\.57350,72\.23730/);
    assert.deepEqual((await sis.get(`/families/${fid}/sos/${id}`)).sos.sms, [{ name: 'Uncle', status: 'accepted' }]); await over(id); await rest(); assert.match(q.sent.at(-1).text, /over/); await sos(); await q.tick(MIN); assert.equal(q.sent.filter((x) => x.url.includes('sms')).length, 3, 'no place after a minute: sent anyway'); await q.db.prepare("UPDATE settings SET value='0' WHERE key='sms_daily_limit'").run(); await over((await sis.get(`/families/${fid}/overview`)).sos[0].id); await sos(HOME); assert.equal(q.sent.filter((x) => x.url.includes('sms')).length, 3, 'limit');
  } finally { await q.stop(); }
});
test('35 sign-in follows a changed password strength', async () => { const u = await k.user('Hash'); await k.db.prepare("UPDATE users SET pass_hash=(SELECT pass_hash FROM users WHERE id=?1) WHERE id=?1").bind(u.id).run(); const { hashPassword } = await import('../src/lib.js'); await k.db.prepare('UPDATE users SET pass_hash=? WHERE id=?').bind(await hashPassword({ PEPPER: 'test-pepper-0123456789', PASSWORD_HASH_ITERATIONS: '500' }, 'password1'), u.id).run(); k.ip = '10.7.7.7'; for (let i = 0; i < 2; i++) await k.call('POST', '/auth/login', { body: { login: u.phone, password: 'password1' } }); assert.ok((await k.sql('SELECT pass_hash h FROM users WHERE id=?', u.id))[0].h.startsWith('1000$')); });
