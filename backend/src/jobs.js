// Runs every minute (Cloudflare Cron). Each step is safe to repeat.
import { J, MIN, HOUR, DAY, nextAt, setting } from './lib.js';
import { membersOf, viewersOf, defaultRecipients, limitsOf } from './access.js';
import { notify, push } from './notify.js';
import { alertSos } from './safety.js';
import { smsSos, purge } from './outbound.js';

export async function minute(c) {
  const errors = [], step = async (name, fn) => { try { await fn(); } catch (e) { errors.push(name); console.error(JSON.stringify({ job: name, error: String(e?.message || e) })); } };
  const fams = {}, fam = async (f) => (fams[f] ??= await c.db.one('SELECT * FROM families WHERE id=?', f)), mem = {}, members = async (f) => (mem[f] ??= await membersOf(c, f));

  await step('sos', async () => {
    const wait = (await setting(c, 'sos_escalation_min')) * MIN;
    for (const s of await c.db.all("SELECT s.*,u.name FROM sos s JOIN users u ON u.id=s.user_id WHERE s.status='active' AND s.next_escalation_at<=?", c.now)) {
      let level = s.level, n = 0; while (level < 3 && !n) n = await alertSos(c, s, await fam(s.family_id), s.name, ++level);
      await c.db.run('UPDATE sos SET level=?,next_escalation_at=? WHERE id=? AND next_escalation_at IS NOT NULL', level, level < 3 ? c.now + wait : null, s.id);
    }
    for (const s of await c.db.all("SELECT * FROM sos WHERE status='active' AND created_at BETWEEN ? AND ?", c.now - 10 * MIN, c.now - 40e3)) await smsSos(c, s, true);
    const retry = await c.db.all("SELECT id FROM notifications WHERE urgent=1 AND delivered_at IS NULL AND push_status IN ('queued','failed','sent') AND push_tries<4 AND created_at BETWEEN ? AND ?", c.now - 30 * MIN, c.now - MIN);
    if (retry.length) await push(c, retry.map((x) => x.id));
  });
  await step('shares', async () => {
    for (const s of await c.db.all("SELECT * FROM shares WHERE state='active' AND expires_at<=?", c.now)) { await c.db.run("UPDATE shares SET state='stopped' WHERE family_id=? AND user_id=? AND expires_at<=?", s.family_id, s.user_id, c.now); await notify(c, [s.user_id], { family: await fam(s.family_id), cat: 'location', key: 'share_end', dedupe: `se:${s.family_id}:${s.expires_at}` }); }
  });
  await step('schedules', async () => {
    for (const s of await c.db.all("SELECT s.* FROM schedules s JOIN families f ON f.id=s.family_id AND f.status='active' WHERE s.enabled=1 AND s.accepted=1 AND s.next_at<=? LIMIT 200", c.now)) {
      const f = await fam(s.family_id), next = s.once_at ? null : nextAt(s.time, s.days, f.tz_offset, c.now);
      await c.db.run('UPDATE schedules SET next_at=?,enabled=? WHERE id=?', next, next ? 1 : 0, s.id); if (c.now - s.next_at > 6 * HOUR) continue; // server was away: do not send very old reminders
      if (s.type === 'checkin') {
        const done = await c.db.one('SELECT 1 x FROM checkins WHERE family_id=? AND user_id=? AND made_at>=?', s.family_id, s.user_id, s.next_at - 30 * MIN);
        await c.db.run('INSERT INTO dues (schedule_id,due_at,deadline,family_id,user_id,status) VALUES (?,?,?,?,?,?) ON CONFLICT DO NOTHING', s.id, s.next_at, s.next_at + s.grace_min * MIN, s.family_id, s.user_id, done ? 'done' : 'pending');
        if (!done) await notify(c, [s.user_id], { family: f, cat: 'reminder', key: 'checkin_due', ref: s.id, dedupe: `due:${s.id}:${s.next_at}` });
      } else await notify(c, [s.user_id], { family: f, cat: 'reminder', key: 'reminder', params: { title: s.title, time: s.next_at }, ref: s.id, dedupe: `rem:${s.id}:${s.next_at}` });
    }
    for (const d of await c.db.all("SELECT d.*,u.name FROM dues d JOIN users u ON u.id=d.user_id WHERE d.status='pending' AND d.deadline<=? LIMIT 200", c.now)) {
      if (!(await c.db.run("UPDATE dues SET status='missed' WHERE schedule_id=? AND due_at=? AND status='pending'", d.schedule_id, d.due_at))) continue;
      const s = await c.db.one('SELECT created_by FROM schedules WHERE id=?', d.schedule_id), all = await members(d.family_id);
      await notify(c, [...defaultRecipients(all, d.user_id), ...all.filter((m) => m.user_id === s.created_by && m.user_id !== d.user_id).map((m) => m.user_id)], { family: await fam(d.family_id), cat: 'missed', key: 'checkin_missed', params: { name: d.name, time: d.due_at }, ref: d.schedule_id, urgent: true, dedupe: `mis:${d.schedule_id}:${d.due_at}` });
    }
  });
  await step('journeys', async () => {
    for (const j of await c.db.all("SELECT j.*,u.name FROM journeys j JOIN users u ON u.id=j.user_id WHERE j.status='active' AND j.eta_at<=?", c.now)) {
      const f = await fam(j.family_id), p = { name: j.name, dest: j.dest_label, time: j.eta_at };
      if (!j.reminded) { await notify(c, [j.user_id], { family: f, cat: 'journey', key: 'journey_due', params: p, ref: j.id, dedupe: `jd:${j.id}:${j.eta_at}` }); await c.db.run('UPDATE journeys SET reminded=1 WHERE id=?', j.id); }
      if (!j.overdue_at && c.now >= j.eta_at + 10 * MIN) { await notify(c, J(j.contacts, []), { family: f, cat: 'journey', key: 'journey_overdue', params: p, ref: j.id, urgent: true, dedupe: `jo:${j.id}:${j.eta_at}` }); await c.db.run('UPDATE journeys SET overdue_at=? WHERE id=?', c.now, j.id); }
      if (c.now >= j.eta_at + 6 * HOUR) await c.db.run("UPDATE journeys SET status='expired',ended_at=? WHERE id=?", c.now, j.id); // stop collecting location
    }
  });
  await step('offline', async () => {
    const lim = c.now - (await setting(c, 'offline_alert_min')) * MIN;
    for (const s of await c.db.all(`SELECT s.*, (SELECT MAX(last_seen) FROM devices d WHERE d.user_id=s.user_id) seen FROM shares s WHERE s.state='active' AND s.offline_alerted=0 AND s.started_at<?1 AND COALESCE((SELECT MAX(last_seen) FROM devices d WHERE d.user_id=s.user_id),?2)<?1`, lim, c.now)) {
      const all = await members(s.family_id), m = all.find((x) => x.user_id === s.user_id); await c.db.run('UPDATE shares SET offline_alerted=1 WHERE family_id=? AND user_id=?', s.family_id, s.user_id);
      if (m) await notify(c, viewersOf(all, m, s, c.now), { family: await fam(s.family_id), cat: 'offline', key: 'offline', params: { name: m.name, time: s.seen }, dedupe: `offl:${s.user_id}:${s.seen}` });
    }
  });
  if (Math.floor(c.now / MIN) % 60 === 7 || c.force) await step('cleanup', () => cleanup(c));
  return errors;
}
/** Hourly: precise locations are not kept longer than the family's own setting, the plan's limit, or the SOS limit. */
export async function cleanup(c) {
  for (const f of await c.db.all('SELECT DISTINCT f.id,f.history_days FROM locations l JOIN families f ON f.id=l.family_id')) {
    const days = Math.min(f.history_days, (await limitsOf(c, f.id)).history_days);
    // history off (0 days): keep only the newest point of each person
    await c.db.run(`DELETE FROM locations WHERE family_id=?1 AND ctx<>'sos' AND ts<?2 AND id NOT IN (SELECT MAX(id) FROM locations WHERE family_id=?1 AND ctx='share' AND ts>?3 GROUP BY user_id)`, f.id, c.now - days * DAY, c.now - 2 * DAY);
  }
  const old = c.now - (await setting(c, 'sos_retention_days')) * DAY;
  await c.db.batch([purge(c),
    c.db.p("DELETE FROM locations WHERE ctx='sos' AND ts<?", old), c.db.p("UPDATE sos SET lat=NULL,lng=NULL,acc=NULL,loc_ts=NULL WHERE status<>'active' AND pressed_at<? AND lat IS NOT NULL", old),
    c.db.p("DELETE FROM locations WHERE ctx='journey' AND ctx_id IN (SELECT id FROM journeys WHERE status<>'active' AND ended_at<?)", c.now - DAY),
    c.db.p('DELETE FROM sessions WHERE expires_at<?', c.now), c.db.p('DELETE FROM rate WHERE reset_at<?', c.now), c.db.p('DELETE FROM invites WHERE expires_at<?', c.now - 30 * DAY),
    c.db.p('DELETE FROM notifications WHERE created_at<?', c.now - 60 * DAY), c.db.p('DELETE FROM checkins WHERE made_at<?', c.now - 180 * DAY), c.db.p("DELETE FROM dues WHERE due_at<?", c.now - 90 * DAY), c.db.p("DELETE FROM journeys WHERE status<>'active' AND ended_at<?", c.now - 90 * DAY)]);
}
