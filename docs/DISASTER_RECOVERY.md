# Backup and disaster recovery
The workflow "Daily backup" does this every night once its two secrets exist, but only while the repository is private (in a public one anybody could download the file), and keeps 14 days. By hand it needs Node 22 and `npx wrangler login` (or `CLOUDFLARE_API_TOKEN`), and the real database id in `backend/wrangler.toml`.

    BACKUP_KEY="long secret" node scripts/backup.mjs make --keep 14     # daily; encrypted (AES-256-GCM), then opened and counted as a check
    BACKUP_KEY="..." node scripts/backup.mjs check backups/FILE.enc

**Restore into a new database, never over the old one:**
1. `node scripts/backup.mjs open backups/FILE.enc restore.sql`
2. `npx wrangler d1 create smart-muhafiz-restored`, then `npx wrangler d1 execute smart-muhafiz-restored --remote --file restore.sql`
3. Put the new id in `wrangler.toml`, deploy, check sign-in, then delete `restore.sql`.

Cloudflare also has D1 "Time Travel" to go back to an earlier minute (7 days on the free plan, 30 on paid; check their page).
Keep in two places outside this computer: `BACKUP_KEY`, `PEPPER`, the Android signing key and its passwords.
**Lost account:** recovery code first. Otherwise a support ticket or call; staff with the "recovery" permission check the person and make a new code (logged). A child's password is reset by a guardian.
