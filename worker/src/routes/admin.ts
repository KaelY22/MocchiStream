import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { getUserFromRequest, timingSafeEqual } from '../lib/auth';
import { cacheDelete, PURGE_SCOPES, purgeCache } from '../lib/cache';
import { tmdbGet } from '../lib/tmdb';
import { cleanUrl, parseIntStrict } from '../lib/validate';
import { neonOrigin, neonVideoNameValid } from '../play/neon';
import { getPlaylist, listPlaylists } from './playlists';

export const adminRoutes = new Hono<AppEnv>();

adminRoutes.use('*', async (c, next) => {
  const isBotDownload = c.req.method === 'PUT' && c.req.path.endsWith('/api/admin/download-links');
  if (isBotDownload) {
    const secret = c.req.header('X-Bot-Secret') || '';
    if (secret && c.env.TG_BOT_SECRET && timingSafeEqual(secret, c.env.TG_BOT_SECRET)) return next();
  }
  const user = await getUserFromRequest(c.req.raw, c.env);
  if (!user || user.is_admin !== 1) return c.json({ error: 'No autorizado' }, 401);
  c.set('user', user);
  await next();
});

async function countValue(env: AppEnv['Bindings'], sql: string, ...binds: unknown[]): Promise<number> {
  const row = await env.DB.prepare(sql).bind(...binds).first<{ c: number }>();
  return row?.c ?? 0;
}

adminRoutes.get('/stats', async (c) => {
  const env = c.env;
  const cachePrefixes = ['search', 'home', 'tmdb', 'details', 'play', 'stream', 'miraculous'];
  const [users, sessions, playlists, playlistItems, downloads, totalCache, ...prefixCounts] = await Promise.all([
    countValue(env, 'SELECT COUNT(*) c FROM users'),
    countValue(env, 'SELECT COUNT(*) c FROM sessions'),
    countValue(env, 'SELECT COUNT(*) c FROM playlists'),
    countValue(env, 'SELECT COUNT(*) c FROM playlist_items'),
    countValue(env, 'SELECT COUNT(*) c FROM download_links'),
    countValue(env, 'SELECT COUNT(*) c FROM cache_keys'),
    ...cachePrefixes.map((p) => countValue(env, 'SELECT COUNT(*) c FROM cache_keys WHERE key LIKE ?', `${p}/%`)),
  ]);
  const cache: Record<string, number> = {};
  let accounted = 0;
  cachePrefixes.forEach((p, i) => {
    cache[p] = prefixCounts[i] ?? 0;
    accounted += prefixCounts[i] ?? 0;
  });
  cache.other = Math.max(0, totalCache - accounted);
  return c.json({
    users,
    sessions,
    playlists,
    playlist_items: playlistItems,
    download_links: downloads,
    cache,
  });
});

adminRoutes.post('/cache/purge', async (c) => {
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  const scope = typeof body?.scope === 'string' ? body.scope : '';
  if (!PURGE_SCOPES.includes(scope)) return c.json({ error: 'Alcance inválido' }, 400);
  try {
    const result = await purgeCache(scope, c.env);
    if (!result) return c.json({ error: 'Alcance inválido' }, 400);
    return c.json({ success: true, scope, ...result });
  } catch {
    return c.json({ error: 'Error al purgar la caché' }, 500);
  }
});

adminRoutes.get('/playlists', async (c) => {
  try {
    return c.json({ playlists: await listPlaylists(c.env) });
  } catch {
    return c.json({ error: 'Error interno' }, 500);
  }
});

adminRoutes.get('/playlists/:id', async (c) => {
  const id = parseIntStrict(c.req.param('id'));
  if (id === null) return c.json({ error: 'ID inválido' }, 400);
  try {
    const playlist = await getPlaylist(id, c.env);
    if (!playlist) return c.json({ error: 'Playlist no encontrada' }, 404);
    return c.json({ playlist });
  } catch {
    return c.json({ error: 'Error interno' }, 500);
  }
});

adminRoutes.post('/playlists', async (c) => {
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return c.json({ error: 'JSON inválido' }, 400);
  const name = String(body.name ?? '').trim();
  if (!name || name.length > 60) return c.json({ error: 'Nombre inválido' }, 400);
  let cover: string | null = null;
  if (body.cover !== undefined && body.cover !== null && body.cover !== '') {
    cover = cleanUrl(body.cover);
    if (!cover) return c.json({ error: 'URL de portada inválida' }, 400);
  }
  try {
    const res = await c.env.DB.prepare('INSERT INTO playlists (name, cover) VALUES (?, ?)').bind(name, cover).run();
    return c.json({ success: true, id: Number(res.meta.last_row_id) }, 201);
  } catch {
    return c.json({ error: 'Error interno' }, 500);
  }
});

adminRoutes.patch('/playlists/:id', async (c) => {
  const id = parseIntStrict(c.req.param('id'));
  if (id === null) return c.json({ error: 'ID inválido' }, 400);
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return c.json({ error: 'JSON inválido' }, 400);
  const existing = await c.env.DB.prepare('SELECT id, name, cover FROM playlists WHERE id = ?')
    .bind(id)
    .first<{ id: number; name: string; cover: string | null }>();
  if (!existing) return c.json({ error: 'Playlist no encontrada' }, 404);
  let name = existing.name;
  if (body.name !== undefined) {
    name = String(body.name).trim();
    if (!name || name.length > 60) return c.json({ error: 'Nombre inválido' }, 400);
  }
  let cover = existing.cover;
  if (body.cover !== undefined) {
    if (body.cover === null || body.cover === '') cover = null;
    else {
      cover = cleanUrl(body.cover);
      if (!cover) return c.json({ error: 'URL de portada inválida' }, 400);
    }
  }
  try {
    await c.env.DB.prepare('UPDATE playlists SET name = ?, cover = ? WHERE id = ?').bind(name, cover, id).run();
    return c.json({ success: true });
  } catch {
    return c.json({ error: 'Error interno' }, 500);
  }
});

adminRoutes.delete('/playlists/:id', async (c) => {
  const id = parseIntStrict(c.req.param('id'));
  if (id === null) return c.json({ error: 'ID inválido' }, 400);
  try {
    await c.env.DB.batch([
      c.env.DB.prepare('DELETE FROM playlist_items WHERE playlist_id = ?').bind(id),
      c.env.DB.prepare('DELETE FROM playlists WHERE id = ?').bind(id),
    ]);
    return c.json({ success: true });
  } catch {
    return c.json({ error: 'Error interno' }, 500);
  }
});

interface TmdbDetailLite {
  id: number;
  title?: string;
  name?: string;
  poster_path?: string | null;
  release_date?: string;
  first_air_date?: string;
  original_language?: string;
  genres?: { id: number; name: string }[];
}

adminRoutes.post('/playlists/:id/items', async (c) => {
  const id = parseIntStrict(c.req.param('id'));
  if (id === null) return c.json({ error: 'ID inválido' }, 400);
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return c.json({ error: 'JSON inválido' }, 400);
  const itemId = String(body.item_id ?? body.id ?? '').trim();
  const type = body.type === 'tv' ? 'tv' : 'movie';
  if (!/^\d{1,10}$/.test(itemId)) return c.json({ error: 'Item inválido' }, 400);
  const pl = await c.env.DB.prepare('SELECT id FROM playlists WHERE id = ?').bind(id).first();
  if (!pl) return c.json({ error: 'Playlist no encontrada' }, 404);
  let d: TmdbDetailLite;
  try {
    d = await tmdbGet<TmdbDetailLite>(`/${type}/${itemId}`, {}, c.env, 86400);
  } catch {
    return c.json({ error: 'Título no encontrado en TMDB' }, 502);
  }
  const title = (d.title || d.name || '').trim().slice(0, 200);
  const poster = d.poster_path ? `https://image.tmdb.org/t/p/w342${d.poster_path}` : null;
  const release = d.release_date || d.first_air_date || null;
  const anime = d.original_language === 'ja' && (d.genres || []).some((g) => g.id === 16) ? 1 : 0;
  try {
    const exists = await c.env.DB.prepare('SELECT id FROM playlist_items WHERE playlist_id = ? AND item_id = ? AND type = ?')
      .bind(id, itemId, type)
      .first();
    if (exists) return c.json({ error: 'Ya está en la playlist' }, 409);
    const count = await countValue(c.env, 'SELECT COUNT(*) c FROM playlist_items WHERE playlist_id = ?', id);
    if (count >= 50) return c.json({ error: 'Máximo 50 títulos por playlist' }, 400);
    const res = await c.env.DB.prepare(
      'INSERT INTO playlist_items (playlist_id, item_id, type, title, poster, release_date, anime, position) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    )
      .bind(id, itemId, type, title, poster, release, anime, count)
      .run();
    return c.json({ success: true, id: Number(res.meta.last_row_id) }, 201);
  } catch {
    return c.json({ error: 'Error interno' }, 500);
  }
});

adminRoutes.delete('/playlists/:id/items/:rowId', async (c) => {
  const id = parseIntStrict(c.req.param('id'));
  const rowId = parseIntStrict(c.req.param('rowId'));
  if (id === null || rowId === null) return c.json({ error: 'ID inválido' }, 400);
  try {
    await c.env.DB.prepare('DELETE FROM playlist_items WHERE id = ? AND playlist_id = ?').bind(rowId, id).run();
    return c.json({ success: true });
  } catch {
    return c.json({ error: 'Error interno' }, 500);
  }
});

adminRoutes.get('/neon/files', async (c) => {
  if (!c.env.NEON_TOKEN) return c.json({ online: false, files: [] });
  const origin = await neonOrigin(c.env);
  if (!origin) return c.json({ online: false, files: [] });
  try {
    const res = await fetch(origin + '/files', { headers: { 'X-Neon-Token': c.env.NEON_TOKEN } });
    if (!res.ok) return c.json({ online: false, files: [] });
    const data = (await res.json()) as { files?: { name?: unknown; size?: unknown }[] };
    const files = (data?.files || [])
      .filter((f) => f && typeof f.name === 'string' && neonVideoNameValid(f.name))
      .map((f) => ({ name: String(f.name), size: Number(f.size) || 0 }));
    return c.json({ online: true, files });
  } catch {
    return c.json({ online: false, files: [] });
  }
});

adminRoutes.put('/download-links', async (c) => {
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return c.json({ error: 'JSON inválido' }, 400);
  const itemId = String(body.item_id ?? '').trim();
  if (!/^\d{1,10}$/.test(itemId)) return c.json({ error: 'Item inválido' }, 400);
  const type = body.type === 'tv' ? 'tv' : 'movie';
  const season = parseIntStrict(body.season ?? 0) ?? 0;
  const episode = parseIntStrict(body.episode ?? 0) ?? 0;
  let url = '';
  if (body.url !== undefined && body.url !== null && body.url !== '') {
    const raw = String(body.url).trim();
    if (/^neon:\/\//i.test(raw)) {
      const name = neonVideoNameValid(raw.slice('neon://'.length));
      if (!name) return c.json({ error: 'URL inválida' }, 400);
      url = 'neon://' + name;
    } else {
      const cleaned = cleanUrl(body.url, 500);
      if (!cleaned) return c.json({ error: 'URL inválida' }, 400);
      url = cleaned;
    }
  }
  try {
    if (!url) {
      await c.env.DB.prepare('DELETE FROM download_links WHERE item_id = ? AND type = ? AND season = ? AND episode = ?')
        .bind(itemId, type, season, episode)
        .run();
    } else {
      await c.env.DB.prepare(
        `INSERT INTO download_links (item_id, type, season, episode, url) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(item_id, type, season, episode) DO UPDATE SET url = excluded.url`,
      )
        .bind(itemId, type, season, episode, url)
        .run();
    }
    await cacheDelete(`details/v3/${type}/${itemId}`, c.env);
    return c.json({ success: true });
  } catch {
    return c.json({ error: 'Error interno' }, 500);
  }
});
