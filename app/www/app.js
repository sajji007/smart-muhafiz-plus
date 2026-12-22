// Start, sign-in, page switching, refreshing and location sending.
import { h, icon, btn, field, inp, check, toast, sheet, oops, api, auth, store, net, outbox, native, deviceId, phoneInfo, position, ago, clock, uuid } from './core.js';
import { t, lang, S } from './i18n.js';
import * as P from './screens.js';
import { sosPage, resumeSos, pendingSos, counting } from './sos.js';
const root = document.getElementById('app');
const app = window.__app = {
  me: null, fams: [], fid: null, ov: null, contacts: [], cfg: store.get('cfg'), prefs: store.get('prefs', {}), lastFix: null,
  look() { lang.now = this.me?.lang || this.prefs.lang || 'ur'; const d = document.documentElement; d.lang = lang.now; d.dir = lang.now === 'ur' ? 'rtl' : 'ltr'; d.classList.toggle('large', !!(this.me?.large_text || this.isSimple())); const th = this.prefs.theme || 'auto'; d.dataset.theme = th === 'auto' ? (matchMedia('(prefers-color-scheme:dark)').matches ? 'dark' : 'light') : th; document.title = t('app'); },
  isSimple() { return this.prefs.simple ?? this.ov?.my_role === 'elder'; }, savePrefs() { store.set('prefs', this.prefs); this.look(); this.draw(true); },
  async start() {
    this.look(); window.addEventListener('sm:out', () => this.me && this.out()); window.addEventListener('hashchange', () => { scrollTo(0, 0); this.draw(true); }); matchMedia('(prefers-color-scheme:dark)').addEventListener('change', () => this.look());
    if (!native && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {}); await auth.load();
    try { this.cfg = await api('GET', '/config'); store.set('cfg', this.cfg); clock.skew = this.cfg.now - Date.now(); } catch { /* use saved */ } await this.reload();
    setInterval(() => document.visibilityState === 'visible' && this.me && this.refresh().catch(() => {}), 20000); document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && this.me && this.refresh().catch(() => {})); window.addEventListener('online', () => this.me && this.refresh().catch(() => {}));
  },
  async reload() {
    let r; try { r = await api('GET', '/me'); store.set('me', r); } catch (e) { if (e.code !== 'network') return this.signIn(); r = store.get('me'); if (!r) return this.signIn(e); }
    this.me = r.user; this.fams = r.families; const act = r.families.filter((f) => f.status === 'active'); this.fid = act.find((f) => f.id === store.get('fid'))?.id || act[0]?.id || null; this.ov = this.fid && store.get(`ov.${this.fid}`); this.contacts = store.get('contacts', []); this.look();
    await this.refresh().catch(() => {}); this.draw(true); this.device(); this.startLocation(); resumeSos(this);
  },
  async refresh() {
    try { await outbox.flush(); if (!this.fid) { const r = await api('GET', '/me'); store.set('me', r); this.fams = r.families; if (r.families.some((f) => f.status === 'active')) return this.reload(); this.draw(); return; }
      const [ov, cs] = await Promise.all([api('GET', `/families/${this.fid}/overview`), api('GET', '/contacts')]); this.contacts = cs.contacts; store.set('contacts', cs.contacts); clock.skew = ov.now - Date.now(); net.last = Date.now(); store.set('last', net.last); const more = ov.unread && ov.unread !== this.seen; this.ov = ov; store.set(`ov.${this.fid}`, ov); if (more) this.news(); this.seen = ov.unread; if (this.locOn !== undefined && this.locOn !== this.wantsLocation()) this.startLocation(); }
    catch (e) { if (e.code === 'not_found') { store.set('fid', null); store.set(`ov.${this.fid}`, null); this.ov = null; this.fid = null; return this.reload(); } this.draw(); throw e; }
    this.draw();
  },
  async news() { // tells the server which alerts reached this open app, and shows them
    const l = (await api('GET', '/alerts')).alerts.filter((a) => !a.read), told = new Set(store.get('told', [])); store.set('alerts', l); if (!l.length) return; await api('POST', '/alerts/ack', { ids: l.map((a) => a.id) });
    const fresh = l.filter((a) => !told.has(a.id)); store.set('told', l.map((a) => a.id)); if (!native && fresh.length && window.Notification?.permission === 'granted') { const reg = await navigator.serviceWorker?.getRegistration(); for (const a of fresh.slice(0, 3)) reg?.showNotification(a.title, { body: a.body, tag: a.id, icon: 'icon-192.png', requireInteraction: a.urgent }); } if (fresh[0] && document.visibilityState === 'visible') toast(fresh[0].title);
  },
  async device() { try { const i = await phoneInfo(); await api('POST', '/device', { id: deviceId(), app_version: '1.0.0', platform: i.platform, model: i.model, battery: i.battery, loc_perm: i.loc_perm, loc_service: i.loc_service, notif_perm: i.notif_perm, network: i.network });
    if (native) { const d = await api('POST', '/device/token', { id: deviceId() }); await native.configure({ base: window.SM_API, token: d.device_token, lang: lang.now, device: deviceId() }); if (this.cfg?.firebase) { const p = await native.pushToken(this.cfg.firebase); if (p.token) await api('POST', '/device', { id: deviceId(), push_token: p.token }); } } } catch (e) { if (e.code !== 'network') console.warn(e.message); } },
  /** Explains first, then asks the phone for permission. */
  async locationReady(settings) {
    const i = await phoneInfo(); if (i.loc_perm === 'always' || (!native && i.loc_perm === 'in_use')) return true;
    const ok = await new Promise((res) => { let r = false; const s = sheet(t('bg_title'), h('p', t('bg_text')), h('div.two', btn(t('refuse'), () => s.close()), btn(t('next'), () => { r = true; s.close(); }, 'p'))); new MutationObserver((_, o) => { if (!s.box.isConnected) { o.disconnect(); res(r); } }).observe(document.body, { childList: true }); }); if (!ok) return false;
    if (native) { await native.requestNotifications(); const r = await native.requestLocation(); if (r.loc_perm === 'denied') { oops({ code: 'no_location' }); return false; } if (r.loc_perm === 'in_use') await native.requestBackground(); this.device(); return true; }
    const p = await position(); if (!p) { oops({ code: 'no_location' }); return false; } this.lastFix = p; if (window.Notification?.permission === 'default') Notification.requestPermission(); this.device(); return true;
  },
  wantsLocation() { const o = this.ov, u = this.me?.id; return !!o && (o.members.find((m) => m.me)?.sharing.state === 'active' || o.journeys.some((j) => j.user_id === u) || o.sos.some((s) => s.user_id === u)); },
  /** Location is collected only while the server says a share, journey or SOS of this person is on. */
  async startLocation() {
    clearTimeout(this.locT); const on = this.locOn = this.wantsLocation(); if (!this.me || !this.fid) return; if (native) return on ? native.start() : native.stop(); if (!on) return;
    let wait = 60; if (document.visibilityState === 'visible' && (await phoneInfo()).loc_perm === 'in_use') { const p = await position(); if (p) { this.lastFix = p; try { const r = await api('POST', '/location', { points: [p] }); wait = r.interval_s; if (r.stop) return; } catch { /* next round */ } } } clearTimeout(this.locT); this.locT = setTimeout(() => this.startLocation(), wait * 1000);
  },
  async out() { this.me = this.ov = null; this.fid = null; clearTimeout(this.locT); if (native) await native.signOut().catch(() => {}); await auth.set(null); store.clear(); P.killMap(); location.hash = ''; this.signIn(); },

  // ---- pages ----
  draw(force) {
    if (!this.me) return; const [page = '', arg] = location.hash.slice(1).split('/'), el = document.activeElement;
    if (!force) { if (counting() || document.querySelector('.sheet')) return; if (page === 'map') { P.drawMap(this); return this.bars(); } if (['member', 'history', 'contacts', 'plan', 'support', 'ticket', 'settings', 'family', 'device', 'prefs', 'alerts', 'privacy'].includes(page)) return this.bars(); if (el && ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)) return; }
    if (page !== 'map' && page !== 'member' && page !== 'history') P.killMap();
    const pages = { '': () => (this.isSimple() ? P.simple(this) : P.home(this)), map: () => P.mapPage(this), sos: () => sosPage(this), alerts: () => P.alerts(this), more: () => P.more(this), members: () => P.members(this), member: () => P.member(this, arg), history: () => P.history(this, arg), contacts: () => P.contacts(this, arg), zones: () => P.zones(this), zone: () => P.zone(this, arg), schedules: () => P.schedules(this), checkins: () => P.checkins(this), journeys: () => P.journeys(this), soshistory: () => P.sosHistory(this), device: () => P.device(this), family: () => P.familyPage(this), privacy: () => P.privacy(this), settings: () => P.settings(this), plan: () => P.plan(this), support: () => P.support(this), ticket: () => P.ticket(this, arg), prefs: () => P.prefs(this) };
    const titles = { map: 'map', sos: 'sos_title', alerts: 'alerts', more: 'more', members: 'members', contacts: 'contacts', zones: 'zones', zone: 'zones', schedules: 'schedules', checkins: 'checkins', journeys: 'journey', soshistory: 'sos_history', device: 'device', family: 'family_settings', privacy: 'privacy', settings: 'settings', plan: 'plan', support: 'support', ticket: 'support', prefs: 'alert_settings', history: 'history', member: 'family' };
    const free = ['sos', 'more', 'contacts', 'device', 'privacy', 'settings', 'support', 'ticket', 'alerts'], body = this.ov || free.includes(page) ? (pages[page] || pages[''])() : this.fid ? h('div.card', t('e_network')) : this.noFamily(), sub = page && !['map', 'sos', 'alerts', 'more'].includes(page), act = this.fams.filter((f) => f.status === 'active');
    const head = h('header.top', sub ? h('button.ib', { type: 'button', 'aria-label': t('back'), onclick: () => history.length > 1 ? history.back() : (location.hash = '') }, icon('arrow-left', 'flip')) : h('img', { src: 'logo.svg', alt: '', width: 40, height: 40 }), h('h1', page ? t(titles[page] || 'home') : this.ov?.family.name || t('app')), !page && act.length > 1 && h('button.ib', { type: 'button', 'aria-label': t('family'), onclick: () => this.switchFamily(act) }, icon('chevrons-up-down')));
    const nav = (href, ic, k, n) => h('a', { href, 'aria-current': (href === '#' ? '' : href.slice(1)) === page ? 'page' : undefined }, icon(ic), t(k), n > 0 && h('span.badge', n > 99 ? '99+' : n));
    root.replaceChildren(h('div.app', head, h('div', { id: 'bars' }), h('main', body)), h('nav.nav', { 'aria-label': t('more') }, h('div', nav('#', 'house', 'home'), nav('#map', 'map', 'map'), h('a.sosn', { href: '#sos' }, 'SOS'), nav('#alerts', 'bell', 'alerts', this.ov?.unread), nav('#more', 'menu', 'more')))); this.bars();
  },
  bars() {
    const b = document.getElementById('bars'), c = this.cfg, p = pendingSos(); if (!b) return; const code = window.SM_BUILD || 0, a = c?.app;
    b.replaceChildren(...[!net.ok && h('div.bar', t('offline', { ago: net.last ? ago(net.last) : '-' })), p && ['failed', 'stale'].includes(p.state) && location.hash !== '#sos' && h('a.btn.r.w', { href: '#sos' }, t('sos_not_sent')), c?.maintenance && h('div.bar', t('maintenance')), c?.notice && h('div.bar.i', c.notice), native && a?.url && a.code > code && h('div.bar.i', t('update'), ' ', a.min_code > code && t('update_must'), ' ', h('a', { href: a.url }, t('download')))].filter(Boolean));
  },
  noFamily() { const w = this.fams.filter((f) => f.status === 'pending'); return h('div.stack', h('h2', t('welcome', { name: this.me.name })), w.map((f) => h('div.card', h('b', t('waiting', { family: f.name })), h('p.dim', t('waiting_text')))), !w.length && h('p', t('start_family')), btn(t('create_family'), () => this.createFamily(), 'p w', 'house'), btn(t('join_family'), () => this.joinFamily(), 'w', 'key-round')); },
  createFamily() { const n = inp({ maxlength: 60 }), s = sheet(t('create_family'), field(t('family_name'), n), btn(t('create_family'), async () => { const r = await api('POST', '/families', { name: n.value }); store.set('fid', r.id); s.close(); location.hash = ''; await this.reload(); }, 'p w')); },
  joinFamily() { const n = inp({ maxlength: 14, autocapitalize: 'characters', ltr: true }), s = sheet(t('join_family'), field(t('invite_code'), n), btn(t('next'), async () => { const r = await api('POST', '/join', { code: n.value }); s.close(); toast(t('waiting', { family: r.family })); location.hash = ''; await this.reload(); }, 'p w')); },
  switchFamily(l) { const s = sheet(t('family'), h('div', l.map((f) => h('button.item', { type: 'button', onclick: async () => { store.set('fid', f.id); s.close(); await this.reload(); } }, icon('house'), h('span.g', f.name), f.id === this.fid && icon('check'))))); },
  showRecovery(code) { sheet(t('recovery_title'), h('p', t('recovery_text')), h('div.code', code), btn(t('copy'), async () => { await navigator.clipboard.writeText(code); toast(t('copied')); }, 'w', 'copy'), btn(t('recovery_saved'), (e) => e.target.closest('.sheet').remove(), 'p w')); },
  signIn(err, mode = 'in') {
    this.look(); const go = (m) => this.signIn(null, m), L = inp({ type: mode === 'up' ? 'tel' : 'text', autocomplete: 'username', autocapitalize: 'none', ltr: true }), pw = inp({ type: 'password', autocomplete: mode === 'in' ? 'current-password' : 'new-password' }), n = inp({ autocomplete: 'name', maxlength: 60 }), rc = inp({ ltr: true, autocapitalize: 'characters' }), a = check(t('adult_ok')), pr = check(t('privacy_ok'));
    const run = async () => { const b = { login: L.value, password: pw.value }; let r; if (mode === 'up') { if (!a.firstChild.checked || !pr.firstChild.checked) throw { code: 'consent_required' }; r = await api('POST', '/auth/register', { phone: L.value, name: n.value, password: pw.value, adult: true, accept_privacy: true, lang: lang.now }); } else r = await api('POST', mode === 'rec' ? '/auth/recover' : '/auth/login', { ...b, recovery_code: rc.value }); await this.reload(); if (r.recovery_code) this.showRecovery(r.recovery_code); };
    const setLang = (v) => { this.prefs.lang = v; store.set('prefs', this.prefs); this.signIn(null, mode); };
    root.replaceChildren(h('main.auth', h('div.center', btn(lang.now === 'ur' ? 'English' : 'اردو', () => setLang(lang.now === 'ur' ? 'en' : 'ur'), 'l', 'languages')), h('img.logo', { src: 'logo.svg', alt: '' }), h('div.center', h('h1', t('app')), h('p.dim', t('tagline'))), err && h('div.bar', t('e_network')),
      h('form.card.stack', { onsubmit: (e) => { e.preventDefault(); e.target.querySelector('.btn.p').click(); } }, mode === 'up' && field(t('your_name'), n), field(t(mode === 'up' ? 'mobile' : 'login_id'), L), mode === 'rec' && field(t('recovery_code'), rc), field(mode === 'in' ? t('password') : `${t(mode === 'up' ? 'password' : 'new_password')} (${t('pw_hint')})`, pw), mode === 'up' && [a, pr, btn(t('read_privacy'), () => sheet(t('privacy'), P.privacyText()), 'l')], btn(t({ in: 'sign_in', up: 'create_account', rec: 'recover' }[mode]), run, 'p w')),
      mode === 'in' ? [btn(t('create_account'), () => go('up'), 'w'), btn(t('forgot'), () => go('rec'), 'l')] : [btn(t('sign_in'), () => go('in'), 'w'), mode === 'rec' && this.cfg?.support_phone && h('p.center.dim', t('recover_help'), ' ', h('a.ltr', { href: `tel:${this.cfg.support_phone}` }, this.cfg.support_phone))], h('p.center.dim', t('by'))));
  },
};
app.start();
