import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { timingSafeEqual } from '../lib/auth';
import { neonOrigin, neonState, neonUrlValid, neonVideoNameValid, saveNeonState, verifyNeonVideo } from '../play/neon';

export const neonRoutes = new Hono<AppEnv>();

neonRoutes.on(['GET', 'HEAD'], '/video/:name', async (c) => {
  const name = neonVideoNameValid(c.req.param('name'));
  if (!name) return c.json({ error: 'Nombre inválido' }, 400);
  const sig = c.req.query('k') || '';
  if (!(await verifyNeonVideo(c.env, name, sig))) return c.json({ error: 'No autorizado' }, 401);
  if (!c.env.NEON_TOKEN) return c.json({ error: 'Neon no configurado' }, 503);
  const origin = await neonOrigin(c.env);
  if (!origin) return c.json({ error: 'Neon offline' }, 503);
  const headers: Record<string, string> = { 'X-Neon-Token': c.env.NEON_TOKEN };
  const range = c.req.header('Range');
  if (range) headers['Range'] = range;
  let upstream: Response;
  try {
    upstream = await fetch(origin + '/video/' + encodeURIComponent(name), { method: c.req.method, headers });
  } catch {
    return c.json({ error: 'Neon no disponible' }, 502);
  }
  if (upstream.status !== 200 && upstream.status !== 206) {
    try {
      await upstream.body?.cancel();
    } catch {}
    if (upstream.status === 416) {
      const cr = upstream.headers.get('content-range');
      const out = new Headers({ 'Content-Type': 'application/json; charset=utf-8' });
      if (cr) out.set('Content-Range', cr);
      return new Response(JSON.stringify({ error: 'Rango inválido' }), { status: 416, headers: out });
    }
    if (upstream.status === 404) return c.json({ error: 'No encontrado' }, 404);
    return c.json({ error: 'Neon no disponible' }, 502);
  }
  const out = new Headers();
  for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
    const v = upstream.headers.get(h);
    if (v) out.set(h, v);
  }
  out.set('Cache-Control', 'private, max-age=0, must-revalidate');
  out.set('Access-Control-Allow-Origin', '*');
  out.set('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges');
  return new Response(c.req.method === 'HEAD' ? null : upstream.body, { status: upstream.status, headers: out });
});

neonRoutes.use('*', async (c, next) => {
  const token = c.req.header('X-Neon-Token') || '';
  if (!c.env.NEON_TOKEN || !token || !timingSafeEqual(token, c.env.NEON_TOKEN)) {
    return c.json({ error: 'No autorizado' }, 401);
  }
  await next();
});

neonRoutes.post('/state', async (c) => {
  let body: { url?: string };
  try {
    body = (await c.req.json()) as { url?: string };
  } catch {
    return c.json({ error: 'JSON inválido' }, 400);
  }
  const url = neonUrlValid(String(body?.url || ''));
  if (!url) return c.json({ error: 'URL inválida' }, 400);
  await saveNeonState(url, c.env);
  return c.json({ ok: true });
});

neonRoutes.get('/state', async (c) => {
  const state = await neonState(c.env);
  if (!state) return c.json({ online: false });
  return c.json({ online: Date.now() - state.updatedAt < 180000, url: state.url, updatedAt: state.updatedAt });
});
