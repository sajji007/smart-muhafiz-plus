// Page helpers, saved data, server calls, the offline queue and the bridge to the Android part.
import { t, lang, S } from './i18n.js';
import { ICONS } from './icons.js';
const BASE = window.SM_API || '';
export const native = window.Capacitor?.isNativePlatform?.() ? window.Capacitor.Plugins.Muhafiz : null;
export const uuid = () => crypto.randomUUID?.() || '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) => (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16));

/** h('div.card#id', {onclick, ...}, children): text is always inserted as text, never as HTML. */
export function h(tag, props, ...kids) {
  if (props === null || typeof props !== 'object' || props instanceof Node || Array.isArray(props)) { kids.unshift(props); props = {}; }
  const [name, ...cls] = tag.split('.'), el = document.createElement(name || 'div'); if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(props)) { if (v === undefined || v === null || v === false) continue; if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (k === 'value' || k === 'checked' || k === 'disabled') el[k] = v; else el.setAttribute(k, v === true ? '' : v); }
  for (const c of kids.flat(3)) if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : String(c)); return el;
}
export const icon = (n, cls = '') => { const s = h(`span.icon${cls ? '.' + cls : ''}`, { 'aria-hidden': 'true' }); s.innerHTML = ICONS[n] || ''; return s; }; // icons are our own fixed files
export const btn = (label, onclick, cls = '', ic) => h(`button.btn${cls ? '.' + cls.split(' ').join('.') : ''}`, { type: 'button', onclick: async (e) => { const b = e.currentTarget; if (b.disabled) return; b.disabled = true; try { await onclick(e); } catch (x) { oops(x); } finally { b.disabled = false; } } }, ic && icon(ic), label);
export const field = (label, input) => h('label.f', label, input);
export const inp = (o = {}) => h(o.ltr ? 'input.ltr' : 'input', { type: 'text', autocomplete: 'off', ...o, ltr: undefined });
export const select = (opts, value, onchange) => { const s = h('select', { onchange }, opts.map(([v, l]) => h('option', { value: v }, l))); if (value != null) s.value = value; return s; };
export const check = (label, checked, onchange, dis) => h('label.c', h('input', { type: 'checkbox', checked: !!checked, disabled: !!dis, onchange }), h('span', label));
export function seg(opts, value, on) { const box = h('div.seg', { role: 'group' }); const draw = () => box.replaceChildren(...opts.map(([v, l]) => h('button', { type: 'button', 'aria-pressed': String(v === box.value), onclick: () => { box.value = v; draw(); on?.(v); } }, l))); box.value = value; draw(); return box; }
export const many = (opts, picked = []) => { const boxes = opts.map(([v, l]) => [v, check(l, picked.includes(v))]); const box = h('div', boxes.map((b) => b[1])); box.values = () => boxes.filter(([, b]) => b.firstChild.checked).map(([v]) => v); return box; };
export const avatar = (m, sm) => h(`span.av${sm ? '.sm' : ''}`, { 'aria-hidden': 'true' }, m.avatar ? h('img', { src: m.avatar, alt: '' }) : [...(m.name || '?')][0]);
export function toast(msg) { document.querySelector('.toast')?.remove(); const e = h('div.toast', { role: 'status' }, msg); document.body.append(e); setTimeout(() => e.remove(), 4200); }
export const errText = (x) => { const k = `e_${x?.code || 'generic'}`; return S[k] ? t(k, x.extra) : t('e_generic'); };
export const oops = (x) => { if (!x?.code) console.error(x); toast(errText(x)); };
export function closeSheets() { document.querySelectorAll('.sheet').forEach((x) => x.shut?.()); }
export function sheet(title, ...body) {
  const last = document.activeElement, close = () => { box.remove(); document.removeEventListener('keydown', esc); last?.focus?.(); }, esc = (e) => e.key === 'Escape' && close();
  const box = h('div.sheet', { role: 'dialog', 'aria-modal': 'true', 'aria-label': title, onclick: (e) => e.target === box && !box.keep && close() }, h('div', h('div.row', h('h2', title), h('button.ib', { type: 'button', 'aria-label': t('close'), onclick: close }, icon('x'))), ...body));
  box.shut = close; document.addEventListener('keydown', esc); document.body.append(box); box.querySelector('input,select,button.btn')?.focus({ preventScroll: true }); return { close, box };
}
export const ask = (text, yes = t('yes'), cls = 'p') => new Promise((res) => { let r = false; const s = sheet(text, h('div.two', btn(t('cancel'), () => s.close()), btn(yes, () => { r = true; s.close(); }, cls))); new MutationObserver((_, o) => { if (!s.box.isConnected) { o.disconnect(); res(r); } }).observe(document.body, { childList: true }); });

// ---- time ----
const pad = (n) => String(n).padStart(2, '0');
export const ago = (ts) => { const m = Math.max(0, Math.floor((Date.now() + clock.skew - ts) / 60e3)); return m < 1 ? t('just_now') : m < 60 ? t('mins_ago', { n: m }) : m < 1440 ? t('hours_ago', { n: Math.floor(m / 60) }) : t('days_ago', { n: Math.floor(m / 1440) }); };
export const clock = { skew: 0 };
export const time = (ts) => new Date(ts).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
export const when = (ts) => { const d = new Date(ts), n = new Date(); return d.toDateString() === n.toDateString() ? time(ts) : `${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${time(ts)}`; };

// ---- saved data on this device ----
export const store = { get: (k, d = null) => { try { return JSON.parse(localStorage.getItem('sm.' + k)) ?? d; } catch { return d; } }, set: (k, v) => { try { v === null ? localStorage.removeItem('sm.' + k) : localStorage.setItem('sm.' + k, JSON.stringify(v)); } catch { /* storage full or blocked */ } }, clear: () => { for (const k of Object.keys(localStorage)) if (k.startsWith('sm.') && !['sm.prefs', 'sm.device'].includes(k)) localStorage.removeItem(k); } };
export const net = { ok: navigator.onLine, last: store.get('last', 0) };
let bearer = null; // Android only: kept in the Keystore-encrypted store, never in localStorage
export const auth = { async load() { if (native) bearer = (await native.secureGet({ key: 'token' })).value || null; }, async set(v) { bearer = v; if (native) v ? await native.secureSet({ key: 'token', value: v }) : await native.secureRemove({ key: 'token' }); } };
export async function api(method, path, body, { timeout = 15000 } = {}) {
  let r; const ac = new AbortController(), tm = setTimeout(() => ac.abort(), timeout);
  try { r = await fetch(`${BASE}/api${path}`, { method, signal: ac.signal, credentials: native ? 'omit' : 'same-origin', headers: { 'x-sm': '1', ...(body && { 'content-type': 'application/json' }), ...(bearer && { authorization: `Bearer ${bearer}` }) }, body: body ? JSON.stringify({ ...body, now: Date.now() }) : undefined }); var j = await r.json(); }
  catch { net.ok = false; throw Object.assign(new Error('network'), { code: 'network' }); } finally { clearTimeout(tm); }
  net.ok = true; if (j.token) await auth.set(j.token);
  if (!r.ok) { if (r.status === 401 && j.error === 'sign_in') window.dispatchEvent(new Event('sm:out')); throw Object.assign(new Error(j.error), { code: j.error, status: r.status, extra: j }); }
  return j;
}
// ---- offline queue: check-ins only. An SOS is never left silently in a queue (see sos.js). ----
export const outbox = {
  all: () => store.get('outbox', []), add(path, body) { store.set('outbox', [...this.all(), { path, body }].slice(-50)); },
  async flush() { if (this.busy) return; this.busy = true; try { for (const x of this.all()) { try { await api('POST', x.path, x.body); } catch (e) { if (e.code === 'network' || e.status >= 500 || e.status === 429 || e.status === 401) return; } store.set('outbox', this.all().filter((y) => y.body.id !== x.body.id)); } } finally { this.busy = false; } },
};
// ---- location + phone status ----
export const deviceId = () => { let d = store.get('device'); if (!d) store.set('device', (d = uuid())); return d; };
export async function position(ms = 12000) {
  if (native) { try { const p = await native.position({ timeout: ms }); return p.lat === undefined ? null : p; } catch { return null; } }
  return new Promise((res) => { if (!navigator.geolocation) return res(null); navigator.geolocation.getCurrentPosition((p) => res({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy, ts: Date.now() }), () => res(null), { enableHighAccuracy: true, timeout: ms, maximumAge: 0 }); });
}
export async function phoneInfo() {
  if (native) return native.info();
  const q = async (name) => { try { return (await navigator.permissions.query({ name })).state; } catch { return 'prompt'; } }, g = await q('geolocation'), n = 'Notification' in window ? Notification.permission : 'denied'; let bat = null; try { bat = Math.round((await navigator.getBattery()).level * 100); } catch { /* not offered by this browser */ }
  return { platform: 'web', model: 'Browser', battery: bat, loc_perm: g === 'granted' ? 'in_use' : g === 'denied' ? 'denied' : 'unknown', loc_service: null, notif_perm: n === 'granted', network: navigator.onLine ? 'online' : 'none' };
}
export const picture = (file, size = 160) => new Promise((res, rej) => { const i = new Image(), u = URL.createObjectURL(file); i.onload = () => { const c = h('canvas', { width: size, height: size }), m = Math.min(i.width, i.height); c.getContext('2d').drawImage(i, (i.width - m) / 2, (i.height - m) / 2, m, m, 0, 0, size, size); URL.revokeObjectURL(u); res(c.toDataURL('image/jpeg', 0.8)); }; i.onerror = rej; i.src = u; });
