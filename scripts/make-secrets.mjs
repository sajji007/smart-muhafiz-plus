// Makes the secret values once, in a file for the owner. Usage: node scripts/make-secrets.mjs FOLDER   (never put this file in GitHub)
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const dir = process.argv[2]; if (!dir) throw new Error('Give a folder outside the project'); mkdirSync(dir, { recursive: true }); const f = join(dir, 'SMART-MUHAFIZ-SECRETS.txt'); if (existsSync(f)) throw new Error('The file exists already. The old values must be kept.');
const r = () => randomBytes(36).toString('base64url'), { d, x, y } = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'jwk' });
writeFileSync(f, `# SMART MUHAFIZ PLUS: KHUFIA VALUES. Do mehfooz jagah copy rakhein, kisi ko na bhejein.\n# GitHub: Settings > Secrets and variables > Actions > New repository secret. Name: MUHAFIZ_SECRETS. Is file ka poora text paste karein.\n# PEPPER kabhi na badlein. BACKUP_KEY ke baghair backup nahi khulta.\nPEPPER=${r()}\nADMIN_SETUP_KEY=${r()}\nBACKUP_KEY=${r()}\nVAPID_PRIVATE_JWK=${JSON.stringify({ kty: 'EC', crv: 'P-256', d, x, y })}\n`, { mode: 0o600 }); console.log('Written:', f);
