import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { requireAuth } from '../lib/auth';
import { parseIntStrict, sanitizeSnapshot } from '../lib/validate';
import type { HistoryEntry, ItemSnapshot } from '../types';

export const syncRoutes = new Hono<AppEnv>();

syncRoutes.use('*', requireAuth);

function parseData(raw: unknown): Record<string, unknown> {
  try {
    const parsed = JSON.parse(String(raw));
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

syncRoutes.get('/all', async (c) => {
  const user = c.get('user');
  const [favs, wl, hist] = await Promise.all([
    c.env.DB.prepare('SELECT item_id, type, data, created_at FROM user_lists WHERE user_id = ? AND kind = ? ORDER BY created_at DESC')
      .bind(user.id, 'favorite')
      .all<{ item_id: string; type: string; data: string; created_at: string }>(),
    c.env.DB.prepare('SELECT item_id, type, data, created_at FROM user_lists WHERE user_id = ? AND kind = ? ORDER BY created_at DESC')
      .bind(user.id, 'watch_later')
      .all<{ item_id: string; type: string; data: string; created_at: string }>(),
    c.env.DB.prepare(
      'SELECT item_id, type, data, season, episode, position, duration, updated_at FROM user_history WHERE user_id = ? ORDER BY updated_at DESC',
    )
      .bind(user.id)
      .all<{
        item_id: string;
        type: string;
        data: string;
        season: number;
        episode: number;
        position: number;
        duration: number;
        updated_at: string;
      }>(),
  ]);
  const favorites = favs.results.map((r) => ({ ...parseData(r.data), id: Number(r.item_id), type: r.type, created_at: r.created_at }));
  const watch_later = wl.results.map((r) => ({ ...parseData(r.data), id: Number(r.item_id), type: r.type, created_at: r.created_at }));
  const history: HistoryEntry[] = hist.results.map((r) => ({
    ...(parseData(r.data) as unknown as Omit<HistoryEntry, 'id' | 'type' | 'season' | 'episode' | 'position' | 'duration' | 'updated_at'>),
    id: Number(r.item_id),
    type: r.type === 'tv' ? 'tv' : 'movie',
    season: r.season,
    episode: r.episode,
    position: r.position,
    duration: r.duration,
    updated_at: r.updated_at,
  }));
  return c.json({ favorites, watch_later, history });
});

syncRoutes.post('/favorites', async (c) => {
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  const parsed = body ? sanitizeSnapshot(body) : null;
  if (!parsed) return c.json({ error: 'Item inválido' }, 400);
  const user = c.get('user');
  const snap: ItemSnapshot = parsed.snapshot;
  await c.env.DB.prepare(
    `INSERT INTO user_lists (user_id, kind, item_id, type, data, created_at) VALUES (?, 'favorite', ?, ?, ?, datetime('now'))
     ON CONFLICT(user_id, kind, item_id, type) DO UPDATE SET data = excluded.data, created_at = datetime('now')`,
  )
    .bind(user.id, parsed.idStr, snap.type, JSON.stringify(snap))
    .run();
  return c.json({ success: true });
});

syncRoutes.delete('/favorites', async (c) => {
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  const id = body ? parseIntStrict(body.id ?? body.item_id) : null;
  if (!id) return c.json({ error: 'Item inválido' }, 400);
  const type = body?.type === 'tv' ? 'tv' : 'movie';
  const user = c.get('user');
  await c.env.DB.prepare("DELETE FROM user_lists WHERE user_id = ? AND kind = 'favorite' AND item_id = ? AND type = ?")
    .bind(user.id, String(id), type)
    .run();
  return c.json({ success: true });
});

syncRoutes.post('/watch-later', async (c) => {
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  const parsed = body ? sanitizeSnapshot(body) : null;
  if (!parsed) return c.json({ error: 'Item inválido' }, 400);
  const user = c.get('user');
  const snap: ItemSnapshot = parsed.snapshot;
  await c.env.DB.prepare(
    `INSERT INTO user_lists (user_id, kind, item_id, type, data, created_at) VALUES (?, 'watch_later', ?, ?, ?, datetime('now'))
     ON CONFLICT(user_id, kind, item_id, type) DO UPDATE SET data = excluded.data, created_at = datetime('now')`,
  )
    .bind(user.id, parsed.idStr, snap.type, JSON.stringify(snap))
    .run();
  return c.json({ success: true });
});

syncRoutes.delete('/watch-later', async (c) => {
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  const id = body ? parseIntStrict(body.id ?? body.item_id) : null;
  if (!id) return c.json({ error: 'Item inválido' }, 400);
  const type = body?.type === 'tv' ? 'tv' : 'movie';
  const user = c.get('user');
  await c.env.DB.prepare("DELETE FROM user_lists WHERE user_id = ? AND kind = 'watch_later' AND item_id = ? AND type = ?")
    .bind(user.id, String(id), type)
    .run();
  return c.json({ success: true });
});

function cleanNumber(raw: unknown, max: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(max, Math.round(n * 100) / 100);
}

syncRoutes.post('/history', async (c) => {
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  const parsed = body ? sanitizeSnapshot(body) : null;
  if (!parsed || !body) return c.json({ error: 'Item inválido' }, 400);
  const season = parseIntStrict(body.season ?? 0) ?? 0;
  const episode = parseIntStrict(body.episode ?? 0) ?? 0;
  if (season > 200 || episode > 5000) return c.json({ error: 'Episodio inválido' }, 400);
  const position = cleanNumber(body.position ?? 0, 86400);
  const duration = cleanNumber(body.duration ?? 0, 86400);
  const user = c.get('user');
  const snap: ItemSnapshot = parsed.snapshot;
  await c.env.DB.prepare(
    `INSERT INTO user_history (user_id, item_id, type, season, episode, data, position, duration, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT(user_id, item_id, type, season, episode)
     DO UPDATE SET data = excluded.data, position = excluded.position, duration = excluded.duration, updated_at = datetime('now')`,
  )
    .bind(user.id, parsed.idStr, snap.type, season, episode, JSON.stringify(snap), position, duration)
    .run();
  return c.json({ success: true });
});

syncRoutes.delete('/history', async (c) => {
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  const id = body ? parseIntStrict(body.id ?? body.item_id) : null;
  if (!id || !body) return c.json({ error: 'Item inválido' }, 400);
  const type = body.type === 'tv' ? 'tv' : 'movie';
  const user = c.get('user');
  const hasSeason = body.season !== undefined && body.season !== null;
  const hasEpisode = body.episode !== undefined && body.episode !== null;
  if (hasSeason && hasEpisode) {
    const season = parseIntStrict(body.season) ?? 0;
    const episode = parseIntStrict(body.episode) ?? 0;
    await c.env.DB.prepare('DELETE FROM user_history WHERE user_id = ? AND item_id = ? AND type = ? AND season = ? AND episode = ?')
      .bind(user.id, String(id), type, season, episode)
      .run();
  } else {
    await c.env.DB.prepare('DELETE FROM user_history WHERE user_id = ? AND item_id = ? AND type = ?')
      .bind(user.id, String(id), type)
      .run();
  }
  return c.json({ success: true });
});
