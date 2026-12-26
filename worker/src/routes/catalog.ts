import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { cacheGet, cachePutJson, fromCache } from '../lib/cache';
import { getDetails, getSeason, homeSection, searchItems, SECTION_LIST, VALID_SECTION_SLUGS } from '../lib/tmdb';
import { parseIntStrict } from '../lib/validate';

export const catalogRoutes = new Hono<AppEnv>();

catalogRoutes.get('/sections', (c) => c.json(SECTION_LIST));

catalogRoutes.get('/sections/:slug', async (c) => {
  const slug = c.req.param('slug');
  if (!VALID_SECTION_SLUGS.has(slug)) return c.json({ error: 'Sección inválida' }, 400);
  const rawPage = parseIntStrict(c.req.query('page') ?? '1');
  const page = Math.min(10, Math.max(1, rawPage ?? 1));
  const effectivePage = slug === 'top10global' ? 1 : page;
  const cacheKey = `home/v11/${encodeURIComponent(slug)}/${effectivePage}`;
  const hit = await cacheGet(cacheKey);
  if (hit) return fromCache(hit);
  try {
    const items = await homeSection(slug, effectivePage, c.env);
    await cachePutJson(cacheKey, items, 86400, c.env);
    return c.json(items);
  } catch {
    return c.json([]);
  }
});

catalogRoutes.get('/search', async (c) => {
  const raw = (c.req.query('q') ?? '').trim();
  if (!raw) return c.json({ error: 'Falta el término de búsqueda' }, 400);
  const q = raw.slice(0, 80);
  try {
    const items = await searchItems(q, c.env);
    return c.json(items);
  } catch {
    return c.json({ error: 'Error al buscar' }, 502);
  }
});

catalogRoutes.get('/details', async (c) => {
  const id = c.req.query('id') ?? '';
  const type = c.req.query('type');
  if (!/^\d{1,10}$/.test(id)) return c.json({ error: 'ID inválido' }, 400);
  if (type !== 'movie' && type !== 'tv') return c.json({ error: 'Tipo inválido' }, 400);
  try {
    const item = await getDetails(id, type, c.env);
    return c.json(item);
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('404')) return c.json({ error: 'No encontrado' }, 404);
    return c.json({ error: 'Error al obtener detalles' }, 502);
  }
});

catalogRoutes.get('/season', async (c) => {
  const id = c.req.query('id') ?? '';
  const season = parseIntStrict(c.req.query('season') ?? '');
  if (!/^\d{1,10}$/.test(id)) return c.json({ error: 'ID inválido' }, 400);
  if (season === null || season < 0 || season > 200) return c.json({ error: 'Temporada inválida' }, 400);
  try {
    const data = await getSeason(id, season, c.env);
    return c.json(data);
  } catch {
    return c.json({ error: 'Error al obtener la temporada' }, 502);
  }
});
