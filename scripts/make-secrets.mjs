// Makes the secret values once, in a file for the owner. Usage: node scripts/make-secrets.mjs FOLDER   (never put this file in GitHub)
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const dir = process.argv[2]; if (!dir) throw new Error('Give a folder outside the project'); mkdirSync(dir, { recursive: true }); const f = join(dir, 'SMART-MUHAFIZ-SECRETS.txt'); if (existsSync(f)) throw new Error('The file exists already. The old values must be kept.');
const r = () => randomBytes(36).toString('base64url'), { d, x, y } = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'jwk' });
writeFileSync(f, `SMART MUHAFIZ PLUS: SECRETS. Keep two copies in safe places. Never share, never upload to GitHub files.\nIn GitHub: Settings > Secrets and variables > Actions > New repository secret. Name on the left, value on the right.\n\nPEPPER = ${r()}\nADMIN_SETUP_KEY = ${r()}\nBACKUP_KEY = ${r()}\nVAPID_PRIVATE_JWK = ${JSON.stringify({ kty: 'EC', crv: 'P-256', d, x, y })}\n\nPEPPER must never change: all passwords would stop working.\nBACKUP_KEY: without it no backup can be opened.\n`, { mode: 0o600 }); console.log('Written:', f);
