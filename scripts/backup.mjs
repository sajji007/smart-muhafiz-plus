// Encrypted database backup, checked by restoring it. Usage:
//   BACKUP_KEY=<long secret> node scripts/backup.mjs make [--local] [--keep 14]     BACKUP_KEY=... node scripts/backup.mjs check FILE     ... open FILE OUT.sql
import { execFileSync } from 'node:child_process';
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, rmSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { gzipSync, gunzipSync } from 'node:zlib';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const R = join(dirname(fileURLToPath(import.meta.url)), '..'), dir = join(R, 'backups'), [cmd, ...a] = process.argv.slice(2), secret = process.env.BACKUP_KEY || ''; if (secret.length < 16) throw new Error('Set BACKUP_KEY (16 or more characters). Without it a backup can never be opened.');
export const seal = (buf) => { const salt = randomBytes(16), iv = randomBytes(12), c = createCipheriv('aes-256-gcm', scryptSync(secret, salt, 32), iv), body = Buffer.concat([c.update(gzipSync(buf)), c.final()]); return Buffer.concat([Buffer.from('SMB1'), salt, iv, c.getAuthTag(), body]); };
const open = (b) => { if (b.subarray(0, 4).toString() !== 'SMB1') throw new Error('Not a Smart Muhafiz backup'); const d = createDecipheriv('aes-256-gcm', scryptSync(secret, b.subarray(4, 20), 32), b.subarray(20, 32)); d.setAuthTag(b.subarray(32, 48)); return gunzipSync(Buffer.concat([d.update(b.subarray(48)), d.final()])); };
function check(sql) { const db = new DatabaseSync(':memory:'); db.exec('PRAGMA foreign_keys=OFF'); db.exec(sql.toString()); if (db.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok') throw new Error('Damaged'); const o = {}; for (const t of ['users', 'families', 'members', 'sos', 'contacts', 'audit', 'plans']) o[t] = db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n; return o; }
if (cmd === 'make') {
  mkdirSync(dir, { recursive: true }); const f = `muhafiz-${new Date().toISOString().replace(/[:.]/g, '-')}`, tmp = join(dir, f + '.sql'), local = a.includes('--local');
  try { execFileSync('npx', ['wrangler', 'd1', 'export', 'smart-muhafiz', local ? '--local' : '--remote', '--output', tmp], { cwd: join(R, 'backend'), stdio: ['ignore', 'ignore', 'inherit'] }); writeFileSync(join(dir, f + '.enc'), seal(readFileSync(tmp))); } finally { rmSync(tmp, { force: true }); }
  console.log(f + '.enc', check(open(readFileSync(join(dir, f + '.enc'))))); const keep = a.includes('--keep') ? Number(a[a.indexOf('--keep') + 1]) : 14; if (!(keep >= 1)) throw new Error('--keep needs a number'); for (const old of readdirSync(dir).filter((x) => x.startsWith('muhafiz-') && x.endsWith('.enc')).sort().slice(0, -keep)) { rmSync(join(dir, old)); console.log('removed old', old); }
} else if (cmd === 'check') console.log('Backup is good', check(open(readFileSync(a[0])))); else if (cmd === 'open') { writeFileSync(a[1], open(readFileSync(a[0])), { mode: 0o600 }); console.log('Written. Delete this file after restoring: it is not encrypted.'); } else throw new Error('make | check FILE | open FILE OUT.sql');
