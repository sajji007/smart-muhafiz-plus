// Two-step sign-in for staff (RFC 6238, works with Google Authenticator and similar apps). The secret is stored encrypted.
import { b64, unb64 } from './lib.js';
const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const newSecret = () => [...crypto.getRandomValues(new Uint8Array(32))].map((x) => ABC[x & 31]).join('');
const raw = (s) => { let bits = ''; for (const c of s) bits += ABC.indexOf(c).toString(2).padStart(5, '0'); return Uint8Array.from(bits.match(/.{8}/g), (x) => parseInt(x, 2)); };
const aes = async (env) => crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`totp|${env.PEPPER}`)), 'AES-GCM', false, ['encrypt', 'decrypt']);
export async function lock(env, s) { const iv = crypto.getRandomValues(new Uint8Array(12)); return `${b64(iv)}.${b64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aes(env), new TextEncoder().encode(s)))}`; }
export async function unlock(env, v) { const [iv, d] = v.split('.'); return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await aes(env), unb64(d))); }
export async function codeAt(secret, step) {
  const k = await crypto.subtle.importKey('raw', raw(secret), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']), m = new DataView(new ArrayBuffer(8)); m.setUint32(4, step);
  const h = new Uint8Array(await crypto.subtle.sign('HMAC', k, m.buffer)), o = h[19] & 15; return String((((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1e6).padStart(6, '0');
}
/** Returns the matching 30-second step (each step can be used once), or 0. */
export async function match(secret, code, now, last) { const t = Math.floor(now / 30000); for (const s of [t, t - 1, t + 1]) if (s > last && (await codeAt(secret, s)) === String(code || '').replace(/\s/g, '')) return s; return 0; }
