"""Drives the real app in a browser with several people (simulated places). Needs `npm run dev` in backend/ on :8787. Usage: python3 scripts/e2e.py OUTDIR"""
import re, sys, random, time
from playwright.sync_api import sync_playwright, expect
OUT = sys.argv[1]; U = 'http://localhost:8787'; R = random.randint(100000, 999999); errs = []
def person(b, name, n, lang='en', lat=29.5735, w=390, h=844, dark=False):
    c = b.new_context(viewport={'width': w, 'height': h}, geolocation={'latitude': lat, 'longitude': 72.2373, 'accuracy': 12}, permissions=['geolocation'], color_scheme='dark' if dark else 'light', service_workers='allow')
    p = c.new_page(); p.on('pageerror', lambda e: errs.append(f'{name}: {e}')); p.on('console', lambda m: m.type == 'error' and 'ERR_' not in m.text and '40' not in m.text and errs.append(f'{name}: {m.text}'))
    p.goto(U); p.get_by_role('button', name='English').click()
    if n is None: return p
    p.get_by_role('button', name='Create account').click(); p.get_by_label('Your name').fill(name); p.get_by_label('Mobile number').fill(f'0300{n}{R}'[:11]); p.get_by_label('Password (').fill('password1')
    for x in p.locator('input[type=checkbox]').all(): x.check()
    p.get_by_role('button', name='Create account').click(); p.get_by_role('button', name='I have saved it').click(); return p
def shot(p, n, full=False): p.wait_for_timeout(350); p.screenshot(path=f'{OUT}/{n}.png', full_page=full)
def go(p, h): p.evaluate(f"location.hash='{h}'"); p.wait_for_timeout(500)
def join(mom, p, role):
    go(mom, '#members'); mom.get_by_role('button', name='Invite someone').click(); mom.locator('.sheet select').select_option(role); mom.get_by_role('button', name='Continue').click(); code = mom.locator('.code').inner_text(); mom.keyboard.press('Escape')
    p.get_by_role('button', name='Join with a code').click(); p.get_by_label('Invitation code').fill(code); p.get_by_role('button', name='Continue').click(); expect(p.get_by_text('Waiting for approval').first).to_be_visible()
    go(mom, '#'); mom.reload(); go(mom, '#members'); mom.get_by_role('button', name='Approve').click(); mom.wait_for_timeout(700); p.reload(); expect(p.get_by_role('heading', name='Khan Family')).to_be_visible()
with sync_playwright() as pw:
    b = pw.chromium.launch(); mom = person(b, 'Sana', 1); shot(mom, '01_nofamily')
    mom.get_by_role('button', name='Create a family').click(); mom.get_by_label('Family name').fill('Khan Family'); mom.locator('.sheet').get_by_role('button', name='Create a family').click(); expect(mom.get_by_role('heading', name='Khan Family')).to_be_visible()
    dad = person(b, 'Imran', 2, lat=29.579); join(mom, dad, 'guardian'); gran = person(b, 'Dadi Jan', 3, lat=29.5738); join(mom, gran, 'elder')
    go(mom, '#members'); mom.get_by_role('button', name='Add a child').click(); mom.get_by_label("Child's name").fill('Ali'); mom.get_by_label('User name').fill(f'ali{R}'); mom.get_by_label('Password (').fill('password1'); shot(mom, '02_child'); mom.locator('.sheet input[type=checkbox]').check(); mom.locator('.sheet').get_by_role('button', name='Add a child').click(); expect(mom.locator('.card.list').get_by_text('Ali')).to_be_visible()
    ali = person(b, 'Ali', None, lat=29.5835); ali.get_by_label('Mobile number (or').fill(f'ali{R}'); ali.get_by_label('Password').fill('password1'); ali.get_by_role('button', name='Sign in').click(); expect(ali.get_by_text('Your location is not shared')).to_be_visible(); assert ali.get_by_role('button', name='Share my location').count() == 0
    mom.get_by_text('Ali', exact=True).click(); mom.get_by_role('button', name='Turn on').click(); mom.locator('.sheet label.c input').last.check(); shot(mom, '03_share'); mom.locator('.sheet').get_by_role('button', name='Turn on').click(); mom.wait_for_timeout(600); ali.reload(); expect(ali.get_by_text('Your location sharing is ON')).to_be_visible(); ali.wait_for_timeout(1500)
    for p in (dad, gran): p.get_by_role('button', name='Share my location').click(); p.locator('.sheet label.c input').last.check(); p.locator('.sheet').get_by_role('button', name='Turn on').click(); expect(p.get_by_text('Your location sharing is ON')).to_be_visible(); p.wait_for_timeout(1200)
    ali.get_by_role('button', name='Reached school').click(); expect(ali.get_by_text('Told 2 people')).to_be_visible(); go(mom, '#'); mom.reload(); expect(mom.get_by_text('Live').first).to_be_visible(); shot(mom, '04_home', True); go(mom, '#map'); mom.wait_for_timeout(700); assert mom.locator('.pin').count() == 3; shot(mom, '05_map')
    go(mom, '#zones'); mom.get_by_role('button', name='Add safe zone').click(); mom.wait_for_timeout(400); mom.locator('.sheet').get_by_role('button', name='School').click(); mom.locator('.sheet .map').click(position={'x': 150, 'y': 120}); shot(mom, '06_zone'); mom.locator('.sheet').get_by_role('button', name='Save').click(); expect(mom.locator('.sheet')).to_have_count(0); mom.wait_for_timeout(500); mom.get_by_role('button', name='Add', exact=True).click(); mom.locator('.sheet').get_by_role('button', name='Save').click(); expect(mom.locator('.sheet')).to_have_count(0); shot(mom, '07_zonepage', True)
    go(mom, '#schedules'); mom.get_by_role('button', name='New reminder').click(); mom.locator('.sheet').get_by_role('button', name='Medicine').click(); mom.get_by_label('Title').fill('BP tablet'); mom.locator('.sheet select').select_option(label='Dadi Jan'); shot(mom, '08_reminder'); mom.locator('.sheet').get_by_role('button', name='Save').click(); expect(mom.get_by_text('Waiting for their yes')).to_be_visible()
    gran.reload(); go(gran, '#contacts'); gran.get_by_role('button', name='Add contact').click(); gran.locator('.sheet').get_by_role('button', name='Sana').click(); gran.locator('.sheet').get_by_role('button', name='Save').click(); expect(gran.get_by_text('Gets app alerts')).to_be_visible(); go(gran, '#'); shot(gran, '09_simple', True)
    go(gran, '#settings'); gran.get_by_role('button', name='اردو').click(); gran.wait_for_timeout(700); go(gran, '#'); shot(gran, '10_simple_ur', True); assert gran.evaluate("document.documentElement.dir") == 'rtl'
    go(dad, '#journeys'); dad.get_by_role('button', name='Start journey').click(); dad.get_by_label('Going to').fill('Bahawalpur'); dad.locator('.sheet label.c input').last.check(); shot(dad, '11_journey'); dad.locator('.sheet').get_by_role('button', name='Start journey').click(); expect(dad.get_by_text('On the way to Bahawalpur')).to_be_visible()
    # SOS: countdown, send, delivery states, acknowledgement
    go(ali, '#sos'); shot(ali, '12_sos', True); ali.locator('.big').click(); expect(ali.get_by_text(re.compile('Sending in'))).to_be_visible(); ali.get_by_role('button', name='Cancel').click(); expect(ali.locator('.big')).to_contain_text('SOS'); ali.locator('.big').click(); ali.get_by_role('button', name='Send now').click(); expect(ali.get_by_text('Alert is active')).to_be_visible(); expect(ali.get_by_text('not confirmed on phone').first).to_be_visible()
    mom.reload(); go(mom, '#'); expect(mom.get_by_role('heading', name='Ali needs help')).to_be_visible(); shot(mom, '13_alarm'); mom.get_by_role('button', name='I have seen it').click(); expect(mom.get_by_text('You told them')).to_be_visible(); ali.reload(); expect(ali.get_by_text('Has seen it')).to_be_visible(); shot(ali, '14_sos_active', True)
    ali.get_by_role('button', name='I am safe').click(); ali.get_by_role('button', name='Yes').click(); expect(ali.locator('.big')).to_be_visible()
    # offline: check-in is queued, SOS says clearly it was not sent, then goes out
    ali.wait_for_timeout(1000); ali.context.set_offline(True); go(ali, '#'); ali.get_by_role('button', name="I'm okay").click(); expect(ali.get_by_text('waiting to be sent')).to_be_visible(); shot(ali, '15_offline'); go(ali, '#sos'); ali.locator('.big').click(); ali.get_by_role('button', name='Send now').click(); expect(ali.get_by_text('NOT SENT')).to_be_visible(timeout=12000); assert ali.locator('a[href="tel:1122"]').count(); shot(ali, '16_sos_offline', True)
    ali.reload(); expect(ali.get_by_text('NOT SENT')).to_be_visible(timeout=12000); ali.context.set_offline(False); expect(ali.get_by_text('Alert is active')).to_be_visible(timeout=15000); go(ali, '#'); expect(ali.get_by_text('waiting to be sent')).to_have_count(0)
    go(ali, '#sos'); ali.get_by_role('button', name='I am safe').click(); ali.get_by_role('button', name='Yes').click()
    mom.context.set_offline(True); mom.reload(); expect(mom.get_by_text('No internet').first).to_be_visible(); expect(mom.get_by_text('Imran').first).to_be_visible(); assert mom.get_by_text('Live', exact=True).count() == 0; mom.context.set_offline(False); mom.reload()
    for pg in ['alerts', 'more', 'members', 'checkins', 'schedules', 'journeys', 'soshistory', 'device', 'family', 'privacy', 'settings', 'plan', 'support', 'prefs', 'contacts']:
        go(mom, '#' + pg); mom.wait_for_timeout(300); w = mom.evaluate('document.documentElement.scrollWidth'); assert w <= 390, (pg, w); assert mom.locator('main').inner_text().strip(), pg
        if pg in ('alerts', 'more', 'device', 'plan', 'settings'): shot(mom, '2_' + pg, True)
    mom.get_by_role('button', name='Add contact'); go(mom, '#settings'); mom.get_by_role('button', name='اردو').click(); mom.wait_for_timeout(600); mom.get_by_role('button', name='گہرا').click(); go(mom, '#'); shot(mom, '30_ur_dark', True)
    for pg in ['', 'sos', 'alerts', 'more', 'schedules', 'device', 'plan', 'support', 'privacy', 'family']:
        go(mom, '#' + pg); w = mom.evaluate('document.documentElement.scrollWidth'); assert w <= 390, ('ur', pg, w)
    go(mom, '#map'); mom.wait_for_timeout(400); mom.set_viewport_size({'width': 1280, 'height': 800}); shot(mom, '31_desktop'); mom.set_viewport_size({'width': 320, 'height': 640}); go(mom, '#'); assert mom.evaluate('document.documentElement.scrollWidth') <= 320; shot(mom, '32_small')
    # admin
    a = b.new_page(viewport={'width': 1280, 'height': 800}); a.on('pageerror', lambda e: errs.append(f'admin: {e}')); a.goto(U + '/admin/#setup')
    if a.get_by_label('Set-up key').count(): a.get_by_label('Set-up key').fill('local-setup-key-000000'); a.get_by_label('Your name').fill('Owner'); a.get_by_label('Email').fill('owner@example.com'); a.get_by_label('Password').fill('long-password-1'); a.get_by_role('button', name='Create Super Admin').click()
    a.wait_for_timeout(1200)
    if a.locator('.login').count(): a.goto(U + '/admin/'); a.reload(); a.get_by_label('Email').fill('owner@example.com'); a.get_by_label('Password').fill('long-password-1'); a.get_by_role('button', name='Sign in').click()
    expect(a.get_by_role('heading', name='Dashboard')).to_be_visible(); shot(a, '40_admin')
    for pg in ['users', 'families', 'devices', 'plans', 'subscriptions', 'payments', 'tickets', 'templates', 'versions', 'settings', 'staff', 'audit']: a.evaluate(f"location.hash='{pg}'"); a.wait_for_timeout(450); assert a.locator('main h1').count(), pg; pg in ('families', 'plans', 'settings') and shot(a, '41_' + pg)
    a.evaluate("location.hash='families'"); a.wait_for_timeout(500); a.get_by_role('button', name='Open').first.click(); a.wait_for_timeout(500); shot(a, '42_family'); assert '29.5' not in a.content()
    print('errors:', errs); assert not errs; print('E2E OK')
