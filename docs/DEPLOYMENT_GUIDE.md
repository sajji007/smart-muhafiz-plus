# Deployment guide
Nothing here has been done yet. Everything starts by hand, after the owner's yes.

1. **GitHub:** make a repository (private is better: the daily backup runs only there) `smart-muhafiz-plus` and upload this project.
2. **Cloudflare token:** My Profile > API Tokens > "Edit Cloudflare Workers", add Account / D1 / Edit. Save it as the repository secret `CLOUDFLARE_API_TOKEN`.
3. **Secrets:** run `node scripts/make-secrets.mjs FOLDER` once and copy `PEPPER`, `ADMIN_SETUP_KEY`, `BACKUP_KEY` and `VAPID_PRIVATE_JWK` into the repository secrets. Keep the file safe; PEPPER must never change.
4. **Deploy:** Actions > "Deploy to Cloudflare" > type `DEPLOY`, domain e.g. `muhafiz.zahi.pk`. The workflow tests, makes the database, then publishes.
5. **First admin:** open `https://ADDRESS/admin/#setup`, enter the set-up key, email and a 12+ character password. This works only once. Then switch on two-step sign-in from the menu.
6. **Firebase (instant alerts, free):** new project > add Android app `pk.zahi.muhafiz` > copy API key, App ID, Project ID, Sender ID into admin Settings. Project settings > Service accounts > new private key; save the whole JSON as the secret `FCM_SERVICE_ACCOUNT` and deploy again.
7. **Android:** Actions > "Android app" with the same address. For Play Store add the four signing secrets listed at the top of that workflow. The first key is forever.
8. **Before real use:** do the phone trial in `TESTING_REPORT.md`.

Free limits to watch: Cloudflare Workers 100,000 requests a day. A phone that shares all day uses roughly 2,900 (one location call and one alert check a minute), and an open app a few more each minute. So the free plan carries about 25 to 30 phones that share all day. Raise "Seconds between location updates" in Settings, or take the paid Workers plan, before going beyond that. Check the current limits on Cloudflare's site.
