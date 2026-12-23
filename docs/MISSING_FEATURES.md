# Missing or limited features
| Item | State | Why / what is needed |
|---|---|---|
| Play Store build | Test APK and AAB build works | Needs the permanent signing key (four repository secrets) |
| Instant alerts when the app is closed | Code ready | Firebase project: 4 public values in admin Settings, `FCM_SERVICE_ACCOUNT` on the server. Until then Android checks about every 15 minutes, and every minute or so while sharing is on |
| Automatic SOS by SMS | Built, switched off | Needs a paid SMS service that accepts a JSON POST: set `SMS_GATEWAY_URL` and `SMS_GATEWAY_TOKEN`, then switch on `sms` in admin Settings. A service with another format needs a small change in `backend/src/outbound.js`. Until then the app opens a ready SMS or WhatsApp message |
| Urgent alerts by email | Built, switched off | Set `EMAIL_API_KEY` and `EMAIL_FROM` (made for Resend), then switch on `email` |
| Instant alerts in a browser | Built | Needs only the secret `VAPID_PRIVATE_JWK` (made by `scripts/make-secrets.mjs`); no Firebase. On iPhone the website must first be added to the home screen |
| Number check by OTP | Not included | Needs paid SMS. A person marks "I called, number is right" |
| Online card / wallet payment | Not included | Needs a merchant account. Transaction number is sent and staff approve it |
| Contacting police, ambulance or Rescue | Not included on purpose | No authorized integration. Call buttons only |
| Daily backup | Workflow ready | Starts by itself when the repository has `CLOUDFLARE_API_TOKEN` and `MUHAFIZ_SECRETS`, and is private |
| iOS | Not started | The pages are shared; the background part must be written for iOS, and an Apple developer account is needed |
| Exact zone borders, uninterrupted tracking | Not possible | GPS and Android limits. The app says so to users |
