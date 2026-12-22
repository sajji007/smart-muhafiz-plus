// Copies the family app and the admin panel into dist-web (website) or app/dist (Android). Usage: node scripts/build-web.mjs [--android https://server buildNumber]
import { cpSync, mkdirSync, rmSync, readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const R = join(dirname(fileURLToPath(import.meta.url)), '..'), nm = join(R, 'node_modules'), android = process.argv[2] === '--android', out = join(R, android ? 'app/dist' : 'dist-web');
rmSync(out, { recursive: true, force: true }); cpSync(join(R, 'app/www'), out, { recursive: true }); mkdirSync(join(out, 'vendor'), { recursive: true });
for (const [a, b] of [['leaflet/dist/leaflet.js', 'leaflet.js'], ['leaflet/dist/leaflet.css', 'leaflet.css'], ['@fontsource-variable/figtree/files/figtree-latin-wght-normal.woff2', 'figtree.woff2'], ['@fontsource/noto-naskh-arabic/files/noto-naskh-arabic-arabic-400-normal.woff2', 'naskh-400.woff2'], ['@fontsource/noto-naskh-arabic/files/noto-naskh-arabic-arabic-700-normal.woff2', 'naskh-700.woff2']]) cpSync(join(nm, a), join(out, 'vendor', b));
const src = readdirSync(join(R, 'app/www')).filter((f) => f.endsWith('.js')).map((f) => readFileSync(join(R, 'app/www', f), 'utf8')).join('\n'), names = readdirSync(join(nm, 'lucide-static/icons')).map((f) => f.replace('.svg', '')), known = new Set(names);
const used = [...new Set([...src.matchAll(/'([a-z][a-z0-9-]*)'/g)].map((m) => m[1]).filter((x) => known.has(x)))].sort();
writeFileSync(join(out, 'icons.js'), `// Lucide icons (ISC licence)\nexport const ICONS = ${JSON.stringify(Object.fromEntries(used.map((n) => [n, readFileSync(join(nm, 'lucide-static/icons', `${n}.svg`), 'utf8').replace(/<!--.*?-->|\n|class="[^"]*"/gs, ' ').replace(/\s+/g, ' ').trim()])))};\n`);
if (android) { const [url, build] = process.argv.slice(3); if (!/^https:\/\/[a-z0-9.-]+$/.test(url || '')) throw new Error('Give the server address, e.g. https://muhafiz.zahi.pk'); writeFileSync(join(out, 'config.js'), `window.SM_API=${JSON.stringify(url)};window.SM_BUILD=${Number(build) || 1};\n`); rmSync(join(out, 'sw.js')); }
else {
  if (existsSync(join(R, 'admin/index.html'))) { cpSync(join(R, 'admin'), join(out, 'admin'), { recursive: true }); cpSync(join(out, 'vendor/figtree.woff2'), join(out, 'admin/figtree.woff2')); cpSync(join(out, 'logo.svg'), join(out, 'admin/logo.svg')); }
  writeFileSync(join(out, 'sw.js'), readFileSync(join(out, 'sw.js'), 'utf8').replace('__BUILD__', createHash('sha256').update(src + readFileSync(join(out, 'style.css'))).digest('hex').slice(0, 10)));
  writeFileSync(join(out, '_headers'), `/*\n  Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob: https:; connect-src 'self'; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: strict-origin-when-cross-origin\n  Permissions-Policy: geolocation=(self), camera=(), microphone=()\n  Strict-Transport-Security: max-age=31536000\n`);
}
console.log(`${out}: ${used.length} icons`);
