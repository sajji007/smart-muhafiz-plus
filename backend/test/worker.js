// Test-only wrapper: lets tests choose the clock. Never deployed (wrangler.toml uses src/index.js).
import { handle } from '../src/index.js';
import { minute } from '../src/jobs.js';
import { database } from '../src/lib.js';
export default { async fetch(req, env, ctx) {
  const now = Number(req.headers.get('x-now')) || Date.now(), url = new URL(req.url);
  if (url.pathname === '/tick') return Response.json({ errors: await minute({ env, db: database(env.DB), now, force: url.searchParams.has('clean'), later: (p) => ctx.waitUntil(p) }) });
  return handle(req, env, ctx, now);
} };
