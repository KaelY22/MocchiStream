import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { timingSafeEqual } from '../lib/auth';
import { neonState, neonUrlValid, saveNeonState } from '../play/neon';

export const neonRoutes = new Hono<AppEnv>();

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
