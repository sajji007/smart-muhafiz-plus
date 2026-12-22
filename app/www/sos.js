// The SOS screen. Rules: never say "sent" before the server answers, never say "delivered" before the other phone answers.
import { h, icon, btn, api, store, uuid, position, time, when, ask, toast, oops, native, net } from './core.js';
import { t } from './i18n.js';
export const wa = (p) => p.replace(/\D/g, '').replace(/^0/, '92');
export const mapLink = (p) => `https://maps.google.com/?q=${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;
const NUMBERS = [{ key: 'rescue', phone: '1122' }, { key: 'police', phone: '15' }];
let timer = null, place = null, retry = null;
export const pendingSos = () => store.get('sos');

export async function sendSos(app) { // called when the countdown ends
  const p = { id: uuid(), fid: app.fid, pressed_at: Date.now(), message: app.me.sos_message || undefined }; store.set('sos', { ...p, state: 'sending' }); app.draw();
  if (native) native.sosMode({ on: true }).catch(() => {});
  position(8000).then((x) => { if (x) { place = x; attempt(app); } }); await attempt(app);
}
async function attempt(app) {
  const p = pendingSos(); if (!p || p.state === 'sent' && p.placed) return; clearTimeout(retry);
  if (p.state !== 'sent' && Date.now() - p.pressed_at > 15 * 60e3) { store.set('sos', { ...p, state: 'stale' }); return app.draw(); } // after 15 minutes the person decides again
  try { await api('POST', `/families/${p.fid}/sos`, { id: p.id, pressed_at: p.pressed_at, message: p.message, ...(place && { lat: place.lat, lng: place.lng, acc: place.acc, loc_ts: place.ts }) }, { timeout: 8000 }); if (!pendingSos()) return; store.set('sos', { ...p, state: 'sent', placed: !!place }); await app.refresh(); app.startLocation(); }
  catch (e) { if (!pendingSos()) return; store.set('sos', { ...p, state: 'failed', code: e.code }); if (e.code !== 'forbidden' && e.code !== 'not_found') retry = setTimeout(() => attempt(app), 5000); }
  app.draw();
}
export const resumeSos = (app) => { const p = pendingSos(); if (p && ['sending', 'failed'].includes(p.state)) attempt(app); };
const smsHref = (nums, app) => { const pos = place || app.lastFix, body = t('sms_text', { name: app.me.name, msg: app.me.sos_message || '', link: pos ? mapLink(pos) : '' }).trim(); return { sms: `sms:${nums.join(',')}?body=${encodeURIComponent(body)}`, wa: (n) => `https://wa.me/${wa(n)}?text=${encodeURIComponent(body)}` }; };
export function callList(app) {
  const cs = app.contacts || [], links = smsHref(cs.map((c) => c.phone), app), local = app.ov?.family.local_numbers?.length ? app.ov.family.local_numbers : NUMBERS.map((n) => ({ name: t(n.key), phone: n.phone }));
  return h('div.stack', cs.length ? h('div.card.list', cs.map((c) => h('div.item', h('div.g', h('b', c.name), h('div.dim', t(c.level === 'family' ? 'family_c' : c.level), ' · ', h('span.ltr', c.phone))), h('a.ib', { href: links.wa(c.phone), target: '_blank', rel: 'noopener', 'aria-label': `${t('whatsapp')} ${c.name}` }, icon('message-circle')), h('a.ib', { href: `tel:${c.phone}`, 'aria-label': t('call_name', { name: c.name }) }, icon('phone')))))
    : h('div.card', h('p.dim', t('contacts_empty')), app.me.kind === 'adult' && h('a.btn.w', { href: '#contacts' }, t('add_contact'))), cs.length > 0 && h('a.btn.w', { href: links.sms }, icon('message-square'), t('sms_all')),
    h('div.card', h('p.dim', t('no_services')), h('div.wrap', local.map((n) => h('a.btn.s', { href: `tel:${n.phone}` }, icon('phone'), n.name, ' ', h('span.ltr', n.phone)))), h('p.dim', t('numbers_note'))));
}
const texted = (s) => (s.sms || []).map((m) => h('div.item', h('b.g', m.name), h(`span.tag.${m.status === 'failed' ? 'r' : 'a'}`, t(m.status === 'failed' ? 'sms_failed' : 'sms_accepted'))));
export const people = (s) => (s.recipients.length ? h('div', s.recipients.map((r) => h('div.item', h('div.g', h('b', r.name), r.note && h('div.dim', r.note)), h(`span.tag.${r.status === 'acknowledged' ? 'g' : r.status === 'delivered' ? 'b' : 'a'}`, t(`st_${r.status}`)))), texted(s)) : h('div', h('p', h('b', t('nobody_to_tell'))), texted(s)));
const closeIt = async (app, s, as, q) => { if (!(await ask(t(q), t('yes'), as === 'cancelled' ? 'p' : 'r'))) return; await api('POST', `/families/${app.fid}/sos/${s.id}/close`, { confirm: true, as }); if (s.user_id === app.me.id) { store.set('sos', null); place = null; if (native) native.sosMode({ on: false }).catch(() => {}); } await app.refresh(); app.startLocation(); };

export function sosPage(app) {
  const p = pendingSos(), mine = app.ov?.sos.find((s) => s.user_id === app.me.id), box = h('div.stack');
  if (mine) box.append(h('div.card.em', h('h2', t('sos_active')), h('p.dim', when(mine.pressed_at)), people(mine)), btn(t('false_alarm'), () => closeIt(app, mine, 'cancelled', 'false_alarm_q'), 'w'), btn(t('mark_resolved'), () => closeIt(app, mine, 'resolved', 'mark_resolved_q'), 'w'));
  else if (p && p.state === 'stale') box.append(h('div.card.em', h('h2', t('sos_not_sent')), h('p', t('sos_stale', { time: time(p.pressed_at) })), h('div.two', btn(t('cancel'), () => { store.set('sos', null); app.draw(); }), btn(t('send'), () => { store.set('sos', null); return sendSos(app); }, 'r'))));
  else if (p && p.state === 'failed') box.append(h('div.card.em', { role: 'alert' }, h('h2', p.code === 'network' ? t('sos_not_sent') : t('sos_not_sent').split(/[:：]/)[0]), h('p', t('sos_not_sent_text'))), btn(t('cancel'), () => { clearTimeout(retry); store.set('sos', null); if (native) native.sosMode({ on: false }).catch(() => {}); app.draw(); }, 'w'));
  else if (p && p.state === 'sending') box.append(h('div.card.em', h('h2', t('sos_sending'))));
  else if (!app.fid) box.append(h('div.card', t('no_family_sos')));
  else {
    if (p) store.set('sos', null); // the alert was closed on another device
    const big = h('button.big', { type: 'button', onclick: () => count() }, h('b', 'SOS'), t('sos_press')), msg = h('div.center.dim', t('sos_explain')), stop = btn(t('cancel'), () => { clearInterval(timer); timer = null; app.draw(); }, 'w'), now = btn(t('sos_now'), () => { clearInterval(timer); timer = null; return sendSos(app); }, 'r w'), hold = h('div.stack', msg);
    const count = () => { if (timer) return; let n = 5; const show = () => { big.replaceChildren(h('b', n)); msg.textContent = t('sos_count', { n }); }; show(); navigator.vibrate?.(200); hold.append(now, stop); position(5000).then((x) => { if (x) place = x; }); timer = setInterval(() => { if (--n <= 0) { clearInterval(timer); timer = null; sendSos(app).catch(oops); } else show(); }, 1000); };
    const tpls = ['tpl1', 'tpl2', 'tpl3'].map((k) => [t(k), t(k)]), m = app.me.sos_message; if (m && !tpls.some(([v]) => v === m)) tpls.unshift([m, m]);
    box.append(big, hold, h('div.card', h('h2', t('sos_message')), h('div.seg', tpls.map(([v]) => h('button', { type: 'button', 'aria-pressed': String(v === m), onclick: async () => { try { app.me = (await api('PUT', '/me', { sos_message: v === m ? '' : v })).user; app.draw(); } catch (e) { oops(e); } } }, v)))));
  }
  box.append(callList(app)); return box;
}
export const counting = () => !!timer;
/** Card shown to people who received someone else's SOS. */
export function sosCard(app, s) {
  if (!s.full) return h('div.card.em', h('h2', t('sos_from', { name: s.name })), h('p', t('other_info')));
  const m = app.ov.members.find((x) => x.id === s.user_id);
  return h('div.card.em.stack', { role: 'alert' }, h('div', h('h2', t('sos_from', { name: s.name })), h('p.dim', when(s.pressed_at)), s.message && h('p', h('b', s.message))),
    h('div.wrap', m?.phone && h('a.btn.p', { href: `tel:${m.phone}` }, icon('phone'), t('call')), s.location ? h('a.btn', { href: mapLink(s.location), target: '_blank', rel: 'noopener' }, icon('map-pin'), t('open_maps')) : h('span.tag.a', t('no_point'))), s.location && h('p.dim', `${when(s.location.ts)} · ${t('within', { m: Math.round(s.location.acc) })}`),
    s.my_ack ? h('span.tag.g', t('ack_done')) : btn(t('i_see'), async () => { await api('POST', `/families/${app.fid}/sos/${s.id}/ack`, {}); await app.refresh(); }, 'r w'), people(s), btn(t('mark_resolved'), () => closeIt(app, s, 'resolved', 'mark_resolved_q'), 'w'));
}
