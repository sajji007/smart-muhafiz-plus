# Missing or limited features
| Item | State | Why / what is needed |
|---|---|---|
| APK and AAB | Not built | Run the "Android app" workflow in GitHub |
| Instant alerts when the app is closed | Code ready | Firebase project: 4 public values in admin Settings, `FCM_SERVICE_ACCOUNT` on the server. Until then Android checks about every 15 minutes, and every minute or so while sharing is on |
| Automatic SMS | Not included | Needs a paid SMS service. The app opens a ready SMS or WhatsApp message instead; the person presses send |
| Email alerts | Not included | Needs an email service |
| Number check by OTP | Not included | Needs paid SMS. A person marks "I called, number is right" |
| Online card / wallet payment | Not included | Needs a merchant account. Transaction number is sent and staff approve it |
| Contacting police, ambulance or Rescue | Not included on purpose | No authorized integration. Call buttons only |
| Admin two-step sign-in | Not included | Recommended: put Cloudflare Access (free for small teams) in front of `/admin/` |
| Backup on a schedule | Script ready | Run it daily on the owner's PC; needs his Cloudflare login |
| iOS | Not started | The pages are shared; the background part must be written for iOS, and an Apple developer account is needed |
| Exact zone borders, uninterrupted tracking | Not possible | GPS and Android limits. The app says so to users |
