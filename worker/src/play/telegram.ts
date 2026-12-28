import { cacheGet, cachePutJson } from '../lib/cache';
import type { Env } from '../env';
import { fetchSafe, USER_AGENT } from '../lib/security';
import { neonOrigin, neonVideoNameValid, neonVideoUrl } from './neon';

export async function findTelegramDownload(
  env: Env,
  itemId: string,
  type: 'movie' | 'tv',
  season: number | null,
  episode: number | null,
  origin: string,
): Promise<string | null> {
  if (!/^\d+$/.test(itemId)) return null;
  try {
    const { results } = await env.DB.prepare(
      'SELECT url FROM download_links WHERE item_id = ? AND type = ? AND ((season = ? AND episode = ?) OR (season = 0 AND episode = 0)) ORDER BY (season = 0) ASC',
    )
      .bind(String(itemId), type, season || 0, episode || 0)
      .all<{ url: string }>();
    for (const row of results || []) {
      if (!row || typeof row.url !== 'string') continue;
      if (/^https?:\/\/t\.me\//i.test(row.url)) {
        const cdn = await resolveTelegram(row.url, env);
        if (cdn) return cdn;
        continue;
      }
      if (/^neon:\/\//i.test(row.url)) {
        const name = neonVideoNameValid(row.url.slice('neon://'.length));
        if (!name) continue;
        const neon = await neonOrigin(env).catch(() => null);
        if (!neon) continue;
        const video = await neonVideoUrl(env, origin, name);
        if (video) return video;
      }
    }
  } catch {}
  return null;
}

export async function resolveTelegram(tgUrl: string, env: Env): Promise<string | null> {
  if (!/^https?:\/\/t\.me\//i.test(tgUrl)) return null;
  const cacheKey = 'tg/v1/' + encodeURIComponent(tgUrl);
  const hit = await cacheGet(cacheKey);
  if (hit) {
    try {
      const cached = (await hit.json()) as { url?: string };
      if (cached && cached.url) return cached.url;
    } catch {}
  }
  const embed = tgUrl.replace(/\/+$/, '') + '?embed=1';
  try {
    const res = await fetchSafe(embed, { allowed: ['t.me'], timeout: 10000, headers: { 'User-Agent': USER_AGENT } });
    if (!res.ok) return null;
    const html = await res.text();
    const m = html.match(/<video[^>]+src="([^"]+)"/i);
    if (!m) return null;
    const url = m[1].replace(/&amp;/g, '&');
    if (!/^https:\/\/[a-z0-9.-]*telesco\.pe\//i.test(url)) return null;
    await cachePutJson(cacheKey, { url }, 7200, env);
    return url;
  } catch {
    return null;
  }
}
