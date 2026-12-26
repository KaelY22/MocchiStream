import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { parseIntStrict } from '../lib/validate';

export const playlistRoutes = new Hono<AppEnv>();

interface PlaylistItemRow {
  id: number;
  item_id: string;
  type: string;
  title: string;
  poster: string | null;
  release_date: string | null;
  anime: number;
}

export function mapPlaylistItem(row: PlaylistItemRow) {
  const release = row.release_date || null;
  return {
    rowId: row.id,
    id: Number(row.item_id) || 0,
    type: row.type === 'tv' ? 'tv' : 'movie',
    title: row.title,
    poster: row.poster,
    year: release ? parseInt(release.slice(0, 4), 10) || null : null,
    release_date: release,
    anime: !!row.anime,
  };
}

export async function listPlaylists(env: AppEnv['Bindings']) {
  const { results } = await env.DB.prepare(
    `SELECT p.id, p.name, p.cover, COUNT(i.id) AS count
     FROM playlists p LEFT JOIN playlist_items i ON i.playlist_id = p.id
     GROUP BY p.id ORDER BY p.name COLLATE NOCASE ASC, p.id ASC`,
  ).all();
  return results;
}

export async function getPlaylist(id: number, env: AppEnv['Bindings']) {
  const pl = await env.DB.prepare('SELECT id, name, cover FROM playlists WHERE id = ?')
    .bind(id)
    .first<{ id: number; name: string; cover: string | null }>();
  if (!pl) return null;
  const { results } = await env.DB.prepare(
    'SELECT id, item_id, type, title, poster, release_date, anime FROM playlist_items WHERE playlist_id = ? ORDER BY release_date IS NULL, release_date ASC, position, id',
  )
    .bind(id)
    .all<PlaylistItemRow>();
  return { ...pl, items: (results || []).map(mapPlaylistItem) };
}

playlistRoutes.get('/', async (c) => {
  try {
    return c.json({ playlists: await listPlaylists(c.env) });
  } catch {
    return c.json({ error: 'Error interno' }, 500);
  }
});

playlistRoutes.get('/:id', async (c) => {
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
