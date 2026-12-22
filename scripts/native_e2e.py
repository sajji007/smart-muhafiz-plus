"""Runs the Android build's pages with a stand-in for the phone bridge: token sign-in, permission text, service start/stop, SOS. Needs the dev server on :8787."""
import json, mimetypes, os, random, urllib.request, urllib.error
from playwright.sync_api import sync_playwright, expect
D = 'app/dist'; errs = []; seen = []
def files(r):
    p = r.request.url.split('https://localhost')[1].split('?')[0].split('#')[0]; f = D + (p if p != '/' else '/index.html')
    r.fulfill(path=f, content_type=mimetypes.guess_type(f)[0] or 'text/html') if os.path.isfile(f) else r.fulfill(status=404)
def server(r):
    q = r.request; h = {k: v for k, v in q.headers.items() if k in ('authorization', 'content-type', 'x-sm')}; h['origin'] = 'https://localhost'; assert 'cookie' not in q.headers
    if q.method == 'OPTIONS': return r.fulfill(status=204, headers={'access-control-allow-origin': 'https://localhost', 'access-control-allow-methods': 'GET,POST,PUT,DELETE', 'access-control-allow-headers': 'authorization,content-type,x-sm'})
    try: x = urllib.request.urlopen(urllib.request.Request('http://localhost:8787' + q.url.split('muhafiz.zahi.pk')[1], data=q.post_data_buffer, method=q.method, headers=h)); code = x.status
    except urllib.error.HTTPError as e: x, code = e, e.code
    r.fulfill(status=code, body=x.read(), headers={'content-type': 'application/json', 'access-control-allow-origin': x.headers.get('access-control-allow-origin') or 'none'})
MOCK = """window.__c=[];window.__v={};window.__p={loc:'unknown',n:false};const inf=()=>({platform:'android',model:'Test phone',battery:55,loc_perm:__p.loc,loc_service:true,notif_perm:__p.n,network:'wifi',battery_ok:false});
const fn={secureGet:async({key})=>({value:__v[key]??null}),secureSet:async({key,value})=>{__v[key]=value},secureRemove:async({key})=>{delete __v[key]},info:async()=>inf(),position:async()=>({lat:29.57,lng:72.23,acc:9,ts:Date.now()}),requestNotifications:async()=>{__p.n=true;return inf()},requestLocation:async()=>{__p.loc='in_use';return inf()},requestBackground:async()=>{__p.loc='always';return inf()}};
window.Capacitor={isNativePlatform:()=>true,Plugins:{Muhafiz:new Proxy({},{get:(_,k)=>async(a)=>{__c.push([k,a]);return fn[k]?fn[k](a||{}):{}}})}};"""
with sync_playwright() as pw:
    b = pw.chromium.launch(); c = b.new_context(viewport={'width': 390, 'height': 844}); c.route('https://localhost/**', files); c.route('https://muhafiz.zahi.pk/**', server); c.add_init_script(MOCK); p = c.new_page(); p.on('pageerror', lambda e: errs.append(str(e))); p.goto('https://localhost/')
    calls = lambda: [x[0] for x in p.evaluate('__c')]
    p.get_by_role('button', name='English').click(); p.get_by_role('button', name='Create account').click(); p.get_by_label('Your name').fill('Phone'); p.get_by_label('Mobile number').fill('0301' + str(random.randint(1000000, 9999999))); p.get_by_label('Password (').fill('password1'); [x.check() for x in p.locator('input[type=checkbox]').all()]; p.get_by_role('button', name='Create account').click(); p.get_by_role('button', name='I have saved it').click()
    assert p.evaluate('!!__v.token') and 'token' not in p.evaluate('JSON.stringify(localStorage)').lower(); p.wait_for_timeout(500); cfg = [x[1] for x in p.evaluate('__c') if x[0] == 'configure'][0]; assert cfg['base'] == 'https://muhafiz.zahi.pk' and cfg['token'] != p.evaluate('__v.token')
    p.get_by_role('button', name='Create a family').click(); p.get_by_label('Family name').fill('F'); p.locator('.sheet').get_by_role('button', name='Create a family').click(); p.wait_for_timeout(700); assert 'start' not in calls()
    p.get_by_role('button', name='Share my location').click(); p.locator('.sheet label.c input').last.check(); p.locator('.sheet').get_by_role('button', name='Turn on').click(); expect(p.get_by_text('even when the app is closed')).to_be_visible(); assert 'requestLocation' not in calls(), 'explain first'; p.get_by_role('button', name='Continue').click(); expect(p.get_by_text('Your location sharing is ON')).to_be_visible(); p.wait_for_timeout(500); k = calls(); assert k.index('requestLocation') < k.index('requestBackground') and k[::-1].index('start') < (k[::-1].index('stop') if 'stop' in k else 999)
    p.get_by_role('button', name='Stop').click(); expect(p.get_by_text('Your location is not shared')).to_be_visible(); p.wait_for_timeout(400); assert [x for x in calls() if x in ('start', 'stop')][-1] == 'stop'
    p.evaluate("location.hash='#sos'"); p.locator('.big').click(); p.get_by_role('button', name='Send now').click(); expect(p.get_by_text('No one else in your family')).to_be_visible(); assert [x for x in calls() if x in ('start', 'stop')][-1] == 'start'; p.evaluate("location.hash='#device'"); expect(p.get_by_text('Let the app work in background')).to_be_visible()
    p.evaluate("location.hash='#settings'"); p.get_by_role('button', name='Sign out').click(); p.locator('.sheet').get_by_role('button', name='Sign out').click(); expect(p.get_by_role('button', name='Create account')).to_be_visible(); assert not p.evaluate('__v.token') and 'signOut' in calls(); assert not errs, errs; print('NATIVE PAGES OK')
