# Smart Muhafiz Plus
Your Family. Your Safety. Our Priority. / آپ کے خاندان کی حفاظت، ہماری ترجیح۔ A product of Zahi Tech.

| Folder | What |
|---|---|
| `backend/` | Server (Cloudflare Worker) and database (D1): `src/`, `migrations/`, `test/` |
| `app/www/` | Family app: Android app and website from the same code |
| `app/android-src/` | Android part: background location, alerts, secure storage |
| `admin/` | Super Admin panel |
| `docs/` | Guides and reports. Start with `PROJECT_STATUS.md` |

    npm install && npm --prefix backend install
    npm run build && npm test
    cp backend/.dev.vars.example backend/.dev.vars && npm --prefix backend run dev     # http://localhost:8787 and /admin/#setup
