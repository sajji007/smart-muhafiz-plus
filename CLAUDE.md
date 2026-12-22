# For the next Claude chat
Read `PROJECT_STATUS.md` first. Continue this project; do not restart it. The owner is not a developer: write to him in Roman Urdu.
- Privacy rules live in `backend/src/access.js`. Never add hidden tracking, microphone/camera use or message reading. Adults control their own location. Staff never see coordinates.
- SOS: never behind a plan or feature flag; never say "sent" before the server answers, or "reached the phone" before that phone confirms.
- Every new text goes in `app/www/i18n.js` in English and Urdu. New family routes must contain `:fid` so the isolation test covers them.
- Database changes: add a new file in `backend/migrations/`; never edit an old one after deployment.
- Never change the `PEPPER` secret or the Android signing key.
- Before finishing: `npm run build && npm test`, `python3 scripts/e2e.py OUT`, `python3 scripts/e2e_extra.py OUT`, `python3 scripts/native_e2e.py` (dev server running), `node scripts/api-doc.mjs`.
- No deployment, paid service or store upload without the owner's yes.
