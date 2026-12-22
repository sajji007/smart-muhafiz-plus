# Testing report (22 December 2026)
Only invented people and simulated places were used.

**Server: 36 of 36 pass** (`npm test`). They run the real code on Cloudflare's local engine with a real D1 database. Tests 01 to 30 follow the 30 points of the master prompt; 24b covers phones with a wrong clock, 31 Firebase, 32 two-step sign-in, 33 browser push, 34 SMS and email, 35 password strength. Outside services were stand-ins. Several rules were broken on purpose to see whether tests notice. One gap was found that way (a removed member coming back) and a test was added.

**Browser: pass** (`scripts/e2e.py`). Five people and an admin: accounts, invitation, approval, child, sharing, map, zone, reminder, journey, SOS with countdown, "not confirmed" then "has seen it", false alarm, offline check-in, offline SOS that says NOT SENT and goes out when internet returns, Urdu right-to-left, dark theme, 320 px screens, all admin pages.

**Second browser run: pass** (`scripts/e2e_extra.py`, on a fresh local database after the first): a wake-up push shows the SOS and changes it to "Reached the phone", back button, recovery code window, two-step sign-in, public pages.

**Android pages: pass** (`scripts/native_e2e.py`) with a stand-in for the phone. The Java code was type-checked against the Android 16 API.

**Backup:** made, checked, refused with a wrong key, restored into an empty local database.

## Not tested
- The Android app on a real phone: background location, alarm sound, restart, battery saving.
- Real Firebase, real browser push companies, real SMS or email services, the live Cloudflare site, real map pictures (blocked in the workspace), many users at once.

## Phone trial before anyone relies on it
1. Two phones, one family. SOS with the other phone locked: time until it rings. Do it 10 times.
2. Same with the app closed from recent apps, on mobile data, and after a restart.
3. SOS in flight mode: red NOT SENT message, call and SMS buttons.
4. One full day of sharing: battery use, and gaps in the history.
5. Walk or drive in and out of a safe zone three times.
6. Stop sharing: the notification must disappear and the family must see "not shared".
