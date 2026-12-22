# Security review of this version
A self-review by the developer (Claude) with automated tests. It is not an independent penetration test; get one before a large public launch.

| Area | What is in place | Tested |
|---|---|---|
| Passwords | PBKDF2-SHA256, own salt, secret pepper on the server. 10,000 rounds on the free Cloudflare plan (10 ms CPU limit); set 100,000 on the paid plan | 01 |
| Sign-in | 10 tries per 15 minutes per account, network limit, same answer for unknown number and wrong password | 02 |
| Recovery | 16-character one-time code, stored hashed, changes after use and signs out everywhere. Support can make a new one with a reason; it is logged and the person is told | 02 |
| Sessions | Random 256-bit tokens, only hashes stored. Website: HttpOnly, Secure, SameSite=Strict cookie. Android: encrypted with the Keystore | 30 |
| Phone background token | Can send location/status and collect alerts, nothing else | 30 |
| Admin two-step sign-in | 6-digit codes (RFC 6238), each works once, secret stored encrypted. The Super Admin can reset it for other staff | 32 |
| Browser push | Empty wake-up message, so no text passes through Google or Mozilla. Only known push addresses are accepted | 33 |
| SMS and email | Off by default, daily limits, never twice to the same person for one event. Addresses are kept 90 days in a send log | 34 |
| Family isolation | One gate for every `:fid` route; strangers get "not found". The test calls every such route as a stranger | 28 |
| Joining | One-use code, 3 days, plus approval by a guardian; returning members need approval again | 04, 05, 06 |
| Location | Stored only when a share, journey or SOS allows it. Adults decide alone; children see that it is on. Stopping hides it at once | 07-10, 21 |
| Staff | No admin route returns coordinates. Permissions per area. Audit log and SOS events cannot be deleted (database triggers) | 27 |
| Fake SOS and spam | 10 per hour per person, one open SOS at a time, false alarms are visible in history | 13, 30 |
| Forged requests, injected code | Custom header and origin check, strict Content-Security-Policy, text never inserted as HTML, every query parameterized | 30 |
| Uploads | Only small PNG/JPEG/WebP pictures, resized in the phone | 30 |
| Transport | HTTPS only; Android refuses plain HTTP. Cloudflare encrypts D1 storage | - |

## Remaining risks
0. If the only Super Admin loses the two-step phone, someone with Cloudflare access must run: `UPDATE staff SET totp_on=0, totp_secret=NULL WHERE email='...'` on the database.
1. `PEPPER` lost = every password stops working. Keep it in two safe places.
2. Phone numbers are not proven by OTP, so someone could register another person's number. That gives no access to a family (approval is needed), but guardians must check who asks to join.
3. The two starting limits are per network; many people behind one mobile network share them (30 new accounts per hour).
4. Server owners with database access can technically read locations. Give Cloudflare access to nobody who does not need it.
5. Map tiles come from OpenStreetMap, which sees which map area is opened. Its free service is for light use; choose a paid or own map service before growth (admin Settings, "Map tiles address").
