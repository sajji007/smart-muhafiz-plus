// Fails when a text used in the app has no translation, or an icon name does not exist.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { S } from '../app/www/i18n.js';
const d = new URL('../app/www/', import.meta.url), src = readdirSync(d).filter((f) => f.endsWith('.js') && f !== 'i18n.js').map((f) => readFileSync(new URL(f, d), 'utf8')).join('\n'), bad = [];
for (const m of src.matchAll(/\bt\('([a-z0-9_]+)'(?! \+)/gi)) if (!S[m[1]]) bad.push(`text ${m[1]}`);
for (const [k, v] of Object.entries(S)) { if (v.length !== 2 || !v[0] || !v[1]) bad.push(`empty ${k}`); const p = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((x) => x[1]).sort().join(); if (p(v[0]) !== p(v[1])) bad.push(`placeholders ${k}`); if (/[\u0900-\u097F]/.test(v[1])) bad.push(`not Urdu ${k}`); }
for (const m of src.matchAll(/icon\('([a-z0-9-]+)'/g)) if (!existsSync(new URL(`../node_modules/lucide-static/icons/${m[1]}.svg`, import.meta.url))) bad.push(`icon ${m[1]}`);
if (bad.length) { console.error([...new Set(bad)].join('\n')); process.exit(1); } console.log(`${Object.keys(S).length} texts in English and Urdu, all used texts found`);
